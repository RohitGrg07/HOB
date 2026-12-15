const next = {Received:"Preparing",Preparing:"Ready",Ready:"Served"};
const columns = "id,table_no,items,total,status,created_at,payment_method,payment_status,upi_address,payment_reference,revision,guest_name";
const kitchenColumns = "id,table_no,items,status,created_at,revision,completed_at,guest_name";
const lifetime = 60 * 60 * 24 * 7;
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,"0")).join("");
const sha = async text => hex(await crypto.subtle.digest("SHA-256",encoder.encode(text)));
const reply = (body,status=200,headers={}) => Response.json(body,{status,headers:{"Cache-Control":"no-store",...headers}});
const fail = (error,status) => reply({error},status);
function serialize(row) {
    const grouped = new Map();
    for (const item of JSON.parse(row.items)) {
        const key = JSON.stringify([item.name,item.price]);
        const previous = grouped.get(key);
        grouped.set(key,{...item,quantity:item.quantity+(previous?.quantity || 0)});
    }
    return {...row,items:[...grouped.values()]};
}
const epoch = () => Math.floor(Date.now()/1000);

function same(a,b) {
    if (a.length !== b.length) return false;
    let result = 0;
    for (let i=0;i<a.length;i++) result |= a.charCodeAt(i)^b.charCodeAt(i);
    return result === 0;
}
function cookie(role,token,age,secure) {
    return "tf_"+role+"="+token+"; HttpOnly; SameSite=Strict; Path=/; Max-Age="+age+(secure?"; Secure":"");
}
async function session(db,request,role) {
    const cookies = request.headers.get("Cookie") || "";
    const token = cookies.split(";").map(part=>part.trim()).find(part=>part.startsWith("tf_"+role+"="))?.split("=")[1];
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const hash = await sha(token);
    return db.prepare("SELECT token_hash,customer_id FROM sessions WHERE token_hash=? AND role=? AND expires_at>?").bind(hash,role,epoch()).first();
}
async function startSession(db,role,customerId,secure) {
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    await db.prepare("INSERT INTO sessions VALUES(?,?,?,?)").bind(await sha(token),role,customerId,epoch()+lifetime).run();
    return reply({role},200,{"Set-Cookie":cookie(role,token,lifetime,secure)});
}
async function readPayload(request) {
    if (!request.headers.get("Content-Type")?.startsWith("application/json")) throw new Error("Expected JSON.");
    const reader = request.body?.getReader();
    if (!reader) throw new Error("Missing request body.");
    const decoder = new TextDecoder();
    let text = "", size = 0;
    while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8192) { await reader.cancel(); throw new Error("Request is too large."); }
        text += decoder.decode(value,{stream:true});
    }
    const data = JSON.parse(text+decoder.decode());
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Expected a JSON object.");
    return data;
}
function guestDetails(value) {
    const name = typeof value?.name === "string" ? value.name.trim().replace(/\s+/g," ") : "";
    const input = typeof value?.phone === "string" ? value.phone.trim().replace(/[\s().-]/g,"") : "";
    const phone = /^\d{10}$/.test(input) ? "91"+input : /^\+[1-9]\d{7,14}$/.test(input) ? input.slice(1) : "";
    if (!name || name.length>70 || /[\x00-\x1f\x7f]/.test(name) || !phone) return null;
    return {name,phone};
}
async function getUpi(db) {
    return (await db.prepare("SELECT value FROM settings WHERE name='upi'").first())?.value || "";
}

async function editOrder(db,id,data,menu) {
    if (!Number.isSafeInteger(data.revision) || !Array.isArray(data.lines) || data.lines.length>100)
        return fail("Enter valid order items.",400);
    const current = await db.prepare("SELECT "+columns+" FROM orders WHERE id=? AND payment_status='Unpaid' "+
        "AND status IN ('Received','Preparing','Ready') AND revision=?").bind(id,data.revision).first();
    if (!current) return fail("This order changed or is closed. Reopen the editor to see its latest items.",409);
    const existing = serialize(current).items;
    const used = new Set();
    const lines = [];
    let needsPreparation = false;
    for (const entry of data.lines) {
        if (!entry || !Number.isInteger(entry.quantity) || entry.quantity<1 || entry.quantity>10000)
            return fail("Enter a valid item quantity.",400);
        const isExisting = Number.isInteger(entry.line) && entry.itemId===undefined;
        const item = isExisting ? existing[entry.line] : menu?.find(dish=>dish.id===entry.itemId);
        const key = isExisting ? "line:"+entry.line : "menu:"+entry.itemId;
        if (!item || (!isExisting && (!Number.isFinite(item.price) || item.price<=0)) || used.has(key)) return fail("The edit contains an invalid or duplicate item.",400);
        used.add(key);
        lines.push({name:item.name,price:item.price,quantity:entry.quantity});
        needsPreparation ||= !isExisting || entry.quantity>item.quantity;
    }
    if (!lines.length && data.cancel!==true) return fail("Confirm cancellation to remove every item.",400);
    const total = lines.reduce((sum,line)=>sum+line.price*line.quantity,0);
    const status = !lines.length ? "Cancelled" : needsPreparation ? "Received" : current.status;
    const changed = await db.prepare("UPDATE orders SET items=?,total=?,status=?,revision=revision+1, "+
        "completed_at=CASE WHEN ?='Cancelled' THEN unixepoch() ELSE NULL END "+
        "WHERE id=? AND revision=? AND payment_status='Unpaid' AND status IN ('Received','Preparing','Ready') RETURNING "+(menu ? kitchenColumns : columns))
        .bind(JSON.stringify(lines),total,status,status,id,data.revision).first();
    return changed ? reply(serialize(changed)) : fail("This order changed. Reopen the editor to see its latest items.",409);
}

export async function route(request, env, assets, menu) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const secure = url.protocol === "https:";
    const db = env.DB;
    if (method === "GET" && path === "/") {
        const table = url.searchParams.get("table");
        const bill = url.searchParams.get("order");
        const view = url.searchParams.get("view");
        const destination = ["admin","kitchen"].includes(view) ? "/staff" :
            /^[1-6]$/.test(table || "") ? "/table/"+table :
            /^[a-f0-9]{48}$/.test(bill || "") ? "/bill/"+bill : null;
        if (destination) return new Response(null,{status:302,headers:{Location:destination,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
    }
    const assetPath = /^\/(table\/[1-6]|bill\/[a-f0-9]{48})$/.test(path) ? "/" : path;
    if (method === "GET" && Object.hasOwn(assets,assetPath)) {
        const [type,body] = assets[assetPath];
        return new Response(body,{headers:{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
    }
    if (method === "GET" && path === "/api/menu") return reply(menu);
    if (method === "GET" && path === "/api/payment-options") return reply({upi:!!await getUpi(db)});
    let data;
    if (method === "POST" || method === "PATCH") {
        const origin = request.headers.get("Origin");
        if (origin && origin !== (env.PUBLIC_ORIGIN || url.origin)) return fail("Invalid request origin.",403);
        try { data = await readPayload(request); }
        catch { return fail("Invalid request.",400); }
    }

    const callTable = path.match(/^\/api\/tables\/([1-6])\/waiter$/);
    if (callTable) {
        const table = Number(callTable[1]);
        if (method === "POST") {
            if (!["Help","Water","Napkins","Bill"].includes(data.reason)) return fail("Choose a valid request.",400);
            await db.prepare("INSERT OR IGNORE INTO waiter_calls(table_no,reason) VALUES(?,?)").bind(table,data.reason).run();
        }
        if (method === "GET" || method === "POST") {
            const call = await db.prepare("SELECT id,reason,status FROM waiter_calls WHERE table_no=? AND status<>'Handled'").bind(table).first();
            return reply(call || null);
        }
    }

    const owner = env.TRUST_SITE_OWNER && !!request.headers.get("oai-authenticated-user-id");
    if (path === "/api/auth/admin" && method === "POST") {
        if (!owner && (!env.ADMIN_KEY || typeof data.key !== "string" || data.key.length > 256 ||
            !same(await sha(data.key),await sha(env.ADMIN_KEY)))) return fail("Invalid admin access key.",401);
        return startSession(db,"admin",null,secure);
    }
    if (path === "/api/auth/state" && method === "GET") {
        const admin = await session(db,request,"admin");
        return reply({admin:!!admin,owner:!!owner,upi:!!await getUpi(db)});
    }
    if (method === "POST" && path === "/api/auth/logout") {
        if (data.role !== "admin") return fail("Invalid role.",400);
        const active = await session(db,request,data.role);
        if (active) await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(active.token_hash).run();
        return reply({},200,{"Set-Cookie":cookie(data.role,"",0,secure)});
    }
    if (path.startsWith("/api/admin/")) {
        if (!await session(db,request,"admin")) return fail("Sign in as admin.",401);
        if (path === "/api/admin/waiter" && method === "GET") {
            const {results} = await db.prepare("SELECT id, table_no, reason, status, created_at FROM waiter_calls WHERE status<>'Handled' ORDER BY created_at,id").all();
            return reply(results);
        }
        const call = path.match(/^\/api\/admin\/waiter\/(\d{1,15})$/);
        if (call && method === "PATCH") {
            const status = data.status;
            if (!["Waiting","On the way"].includes(status)) return fail("Invalid request status.",400);
            const changed = await db.prepare("UPDATE waiter_calls SET status=? WHERE id=? AND status=? RETURNING status")
                .bind(status === "Waiting" ? "On the way" : "Handled",Number(call[1]),status).first();
            return changed ? reply(changed) : fail("This request was already updated.",409);
        }
        if (path === "/api/admin/settings") {
            if (method === "GET") return reply({upi:await getUpi(db)});
            if (method === "PATCH") {
                const upi = typeof data.upi === "string" ? data.upi.trim().toLowerCase() : null;
                if (upi === null || (upi && !/^[a-z0-9._-]{2,64}@[a-z0-9.-]{2,32}$/.test(upi))) return fail("Enter a valid merchant UPI ID.",400);
                await db.prepare("INSERT INTO settings VALUES('upi',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").bind(upi).run();
                return reply({upi});
            }
        }
        if (path === "/api/admin/orders" && method === "GET") {
            const [active, recent] = await db.batch([
                db.prepare("SELECT "+kitchenColumns+" FROM orders WHERE status NOT IN ('Served','Cancelled') ORDER BY id DESC"),
                db.prepare("SELECT "+kitchenColumns+" FROM orders WHERE status IN ('Served','Cancelled') AND hidden_from_recent_at IS NULL ORDER BY completed_at DESC,id DESC LIMIT 50")
            ]);
            return reply([...active.results,...recent.results].map(serialize));
        }
        const receipt = path.match(/^\/api\/admin\/orders\/(\d{1,15})\/receipt(?:\/(print|payment))?$/);
        if (receipt && ((!receipt[2] && method==="GET") || (receipt[2] && method==="PATCH"))) {
            const id = Number(receipt[1]);
            const fields = "id,table_no,guest_name,guest_phone,items,total,payment_status,payment_method,created_at";
            if (receipt[2]==="payment") {
                if (!["UPI","Card","Cash"].includes(data.method)) return fail("Choose UPI, Card or Cash.",400);
                const updated = await db.prepare("UPDATE orders SET payment_method=?,payment_status='Paid' "+
                    "WHERE id=? AND status='Served' AND payment_status=? AND payment_method IS ? RETURNING "+fields)
                    .bind(data.method,id,data.previousStatus ?? null,data.previousMethod ?? null).first();
                if (updated) return reply(serialize(updated));
                const current = await db.prepare("SELECT "+fields+" FROM orders WHERE id=? AND status='Served'").bind(id).first();
                if (current?.payment_status==="Paid" && current.payment_method===data.method) return reply(serialize(current));
                return fail("This bill changed. Reopen it before saving the payment method.",409);
            }
            if (receipt[2]==="print") {
                if (!["Cash","UPI","Card","Other"].includes(data.method)) return fail("Choose a payment method.",400);
                if (data.confirmCash===true && data.method==="Cash") {
                    const paid = await db.prepare("UPDATE orders SET payment_status='Paid' WHERE id=? AND status='Served' "+
                        "AND payment_method='Cash' AND payment_status='Pending confirmation' RETURNING "+fields).bind(id).first();
                    if (paid) return reply(serialize(paid));
                }
                const upi = await getUpi(db);
                const updated = await db.prepare("UPDATE orders SET "+
                    "upi_address=CASE WHEN COALESCE(payment_method,?)='UPI' THEN COALESCE(upi_address,?) ELSE upi_address END, "+
                    "payment_method=COALESCE(payment_method,?), payment_status='Pending confirmation' "+
                    "WHERE id=? AND status='Served' AND payment_status IN ('Unpaid','Awaiting transfer') RETURNING "+fields)
                    .bind(data.method,upi || null,data.method,id).first();
                if (updated) return reply(serialize(updated));
            }
            const order = await db.prepare("SELECT "+fields+" FROM orders WHERE id=? AND status='Served'").bind(id).first();
            return order ? reply(serialize(order)) : fail("Complete the order before opening its bill.",404);
        }
        const recent = path.match(/^\/api\/admin\/orders\/recent(?:\/(\d{1,15}))?$/);
        if (recent && method === "PATCH") {
            const id = recent[1] ? Number(recent[1]) : null;
            const table = data.table;
            if (id === null && (!Number.isInteger(table) || table<1 || table>6))
                return fail("Select a table to clear its recent orders.",400);
            const filter = id === null ? "table_no=?" : "id=?";
            const result = await db.prepare("UPDATE orders SET hidden_from_recent_at=unixepoch() "+
                "WHERE hidden_from_recent_at IS NULL AND status IN ('Served','Cancelled') AND "+filter).bind(id ?? table).run();
            return reply({hidden:result.meta?.changes ?? result.changes});
        }
        const match = path.match(/^\/api\/admin\/orders\/(\d{1,15})\/(status|payment|items)$/);
        if (match && method === "PATCH") {
            const id = Number(match[1]);
            if (match[2] === "status" && typeof data.status === "string" && Object.hasOwn(next,data.status)) {
                const revision = Number.isSafeInteger(data.revision) ? data.revision : null;
                const row = await db.prepare("UPDATE orders SET status=?,revision=revision+1,completed_at=CASE WHEN status='Ready' THEN unixepoch() END WHERE id=? AND status=? AND (? IS NULL OR revision=?) RETURNING status")
                    .bind(next[data.status],id,data.status,revision,revision).first();
                return row ? reply(row) : fail("The order status has changed.",409);
            }
            if (match[2] === "items") {
                return editOrder(db,id,data,menu);
            }
            if (match[2] === "payment") {
                const row = await db.prepare("UPDATE orders SET payment_status='Paid' WHERE id=? AND payment_status='Pending confirmation' RETURNING payment_status").bind(id).first();
                return row ? reply(row) : fail("There is no payment awaiting confirmation.",409);
            }
            return fail("Invalid order status.",400);
        }
        return fail("Page not found.",404);
    }
    if (path === "/api/orders" || path.startsWith("/api/orders/")) {
        if (method === "POST" && path === "/api/orders") {
            const {table,items,token,previousOrder,guest} = data;
            const details = guestDetails(guest);
            if (guest !== undefined && !details) return fail("Enter your name and a valid phone number.",400);
            if (!Number.isInteger(table) || table<1 || table>6) return fail("Choose table 1 through 6.",400);
            if (!items || typeof items !== "object" || Array.isArray(items) || !Object.keys(items).length) return fail("Choose at least one item.",400);
            if (typeof token !== "string" || !/^[a-f0-9]{48}$/.test(token)) return fail("Invalid checkout ID.",400);
            const lines = [];
            for (const [key,quantity] of Object.entries(items)) {
                const item = menu.find(entry=>entry.id===key);
                if (!item || !Number.isFinite(item.price) || item.price<=0) return fail("This dish is unavailable to order.",400);
                if (!Number.isInteger(quantity) || quantity<1 || quantity>20) return fail("Each quantity must be between 1 and 20.",400);
                lines.push({name:item.name,price:item.price,quantity});
            }
            const total = lines.reduce((sum,line)=>sum+line.price*line.quantity,0);
            const encoded = JSON.stringify(lines);
            if (previousOrder !== undefined) {
                if (typeof previousOrder !== "string" || !/^[a-f0-9]{48}$/.test(previousOrder) || token === previousOrder)
                    return fail("Invalid saved order.",400);
                const order = await db.prepare(
                    "UPDATE orders SET items=(SELECT json_group_array(json(value)) FROM ("+
                    "SELECT value FROM json_each(orders.items) UNION ALL SELECT value FROM json_each(?))), "+
                    "total=total+?, status='Received', revision=revision+1, completed_at=NULL, hidden_from_recent_at=NULL, additions=json_insert(additions,'$[#]',?) "+
                    "WHERE token=? AND table_no=? AND customer_id IS NULL AND status<>'Cancelled' AND payment_status='Unpaid' "+
                    "AND NOT EXISTS (SELECT 1 FROM json_each(additions) WHERE value=?) "+
                    "RETURNING "+columns+",token")
                    .bind(encoded,total,token,previousOrder,table,token).first();
                if (order) return reply(serialize(order),200);
                const replay = await db.prepare("SELECT "+columns+",token FROM orders WHERE token=? AND table_no=? "+
                    "AND customer_id IS NULL AND EXISTS (SELECT 1 FROM json_each(additions) WHERE value=?)")
                    .bind(previousOrder,table,token).first();
                if (replay) return reply(serialize(replay),200);
                const previous = await db.prepare(
                    "SELECT status,payment_status FROM orders WHERE token=? AND table_no=? AND customer_id IS NULL")
                    .bind(previousOrder,table).first();
                if (!previous || previous.status==="Cancelled")
                    return fail("This order is no longer active. Refresh the menu to start a new order.",409);
                if (previous.payment_status!=="Unpaid")
                    return fail("This bill is already in payment. Open your bill or ask staff for help.",409);
                return fail("The order changed. Please try adding your items again.",409);
            }
            const inserted = await db.prepare("INSERT INTO orders(token,table_no,items,total,guest_name,guest_phone) VALUES(?,?,?,?,?,?) ON CONFLICT(token) DO NOTHING RETURNING "+columns+",token")
                .bind(token,table,encoded,total,details?.name || null,details?.phone || null).first();
            if (inserted) return reply(serialize(inserted),201);
            const order = await db.prepare("SELECT "+columns+",token FROM orders WHERE token=? AND customer_id IS NULL").bind(token).first();
            if (!order || order.table_no !== table || order.items !== encoded)
                return fail("This checkout has changed. Refresh the menu to start again.",409);
            return reply(serialize(order),201);
        }
        const match = path.match(/^\/api\/orders\/([a-f0-9]{48})(?:\/(payment|items|contact))?$/);
        if (!match) return fail("Order not found.",404);
        const token = match[1];
        if (method === "GET" && !match[2]) {
            const row = await db.prepare("SELECT "+columns+" FROM orders WHERE token=? AND customer_id IS NULL").bind(token).first();
            return row ? reply(serialize(row)) : fail("Order not found.",404);
        }
        if (method === "PATCH" && match[2] === "contact") {
            const details = guestDetails(data);
            if (!details) return fail("Enter your name and a valid phone number.",400);
            const order = await db.prepare("UPDATE orders SET guest_name=COALESCE(guest_name,?),guest_phone=COALESCE(guest_phone,?) "+
                "WHERE token=? AND customer_id IS NULL RETURNING "+columns).bind(details.name,details.phone,token).first();
            return order ? reply(serialize(order)) : fail("Order not found.",404);
        }
        if (method === "PATCH" && match[2] === "items") {
            const order = await db.prepare("SELECT id FROM orders WHERE token=? AND customer_id IS NULL").bind(token).first();
            return order ? editOrder(db,order.id,data) : fail("Order not found.",404);
        }
        if (method === "PATCH" && match[2] === "payment") {
            if (data.method === "Cash" || data.method === "UPI") {
                const upi = data.method === "UPI" ? await getUpi(db) : "";
                if (data.method === "UPI" && !upi) return fail("UPI is not configured. Ask restaurant staff.",409);
                const status = data.method === "Cash" ? "Pending confirmation" : "Awaiting transfer";
                const row = await db.prepare("UPDATE orders SET payment_method=?,payment_status=?,upi_address=? WHERE token=? AND customer_id IS NULL AND status='Served' AND payment_status='Unpaid' RETURNING "+columns)
                    .bind(data.method,status,upi||null,token).first();
                return row ? reply(serialize(row)) : fail("Payment is available after staff complete the meal, and only once per bill.",409);
            }
            const reference = typeof data.reference === "string" ? data.reference.trim() : "";
            if (!/^\d{12}$/.test(reference)) return fail("Enter the 12-digit UPI reference shown by your payment app.",400);
            const row = await db.prepare("UPDATE OR IGNORE orders SET payment_reference=?,payment_status='Pending confirmation' WHERE token=? AND customer_id IS NULL AND payment_method='UPI' AND payment_reference IS NULL AND payment_status IN ('Awaiting transfer','Pending confirmation') RETURNING "+columns)
                .bind(reference,token).first();
            return row ? reply(serialize(row)) : fail("This reference is already in use or the order isn't awaiting a UPI transfer.",409);
        }
    }
    return fail("Page not found.",404);
}
