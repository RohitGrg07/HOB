const app = document.querySelector("#app");
const message = document.querySelector("#message");
const next = {Received:"Start preparing",Preparing:"Mark ready",Ready:"Complete meal"};
const escape = text => String(text).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const labels = {Received:"New order",Preparing:"Preparing",Ready:"Ready",Served:"Complete",Cancelled:"Cancelled"};
let state, selected=0, orders=[], calls=[], snapshot="", pending=false, noticeTimer, draft, catalog;

async function api(path,method="GET",data) {
    const options = {method};
    if (data) Object.assign(options,{headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    const response = await fetch(path,options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The request failed.");
    return result;
}
function notice(text) {
    message.textContent = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(()=>{message.textContent="";},5000);
}
function isActive(order) { return Object.hasOwn(next,order.status); }
function ticket(order) {
    const count = order.items.reduce((sum,item)=>sum+item.quantity,0);
    return `<article class="ticket" data-ticket="${order.id}">
        <div class="ticket-head"><div><span class="eyebrow">Table ${order.table_no}</span><h3>${escape(order.guest_name || "Guest")}</h3></div>
        <div class="recent-ticket-actions"><span class="badge stage-${escape(order.status)}">${labels[order.status]}</span>
        ${isActive(order)?"":`<button class="secondary recent-close" data-dismiss-recent="${order.id}" aria-label="Remove order ${order.id} from recent orders" title="Remove from Recent orders">×</button>`}</div></div>
        <ul>${order.items.map(item=>`<li><span>${escape(item.name)}</span><strong>× ${item.quantity}</strong></li>`).join("")}</ul>
        <div class="ticket-foot"><span>${count} ${count===1?"item":"items"}</span>
        ${isActive(order) ? `<div class="actions"><button class="secondary" data-edit="${order.id}">Edit order</button><button data-status="${order.status}" data-order="${order.id}" data-revision="${order.revision}">${next[order.status]}</button></div>` : order.status==="Served"?`<button class="secondary" data-receipt="${order.id}">Print and WhatsApp</button>`:""}</div>
        </article>`;
}
function elapsed(time) {
    const seconds=Math.max(0,Math.floor(Date.now()/1000-time));
    return Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
}
function updateTimers() {
    for (const time of document.querySelectorAll("[data-call-time]")) time.textContent=elapsed(Number(time.dataset.callTime));
}
function paintCalls() {
    const region=document.querySelector("#waiter-calls");
    region.hidden=calls.length===0;
    region.querySelector("#waiter-count").textContent=calls.length;
    region.querySelector("#waiter-list").innerHTML=calls.map(call=>`<article class="call-card">
        <div><span class="eyebrow">TABLE ${call.table_no}</span><h3>${call.reason==="Help"?"Needs help":escape(call.reason)+" requested"}</h3>
        <p>${call.status==="On the way"?"Waiter on the way":"Waiting for staff"} · <span data-call-time="${call.created_at}">${elapsed(call.created_at)}</span></p></div>
        <button type="button" data-call="${call.id}" data-call-status="${escape(call.status)}">${call.status==="Waiting"?"Accept call":"Mark handled"}</button></article>`).join("");
}
function paint() {
    const active = orders.filter(isActive);
    const visible = selected ? orders.filter(order=>order.table_no===selected) : orders;
    const queue = visible.filter(isActive);
    const recent = visible.filter(order=>!isActive(order));
    const rooms = document.querySelector("#tables");
    rooms.innerHTML = Array.from({length:6},(_,index)=>{
        const table = index+1;
        const tickets = active.filter(order=>order.table_no===table);
        const fresh = tickets.some(order=>order.status==="Received");
        const call = calls.find(entry=>entry.table_no===table);
        const summary = call ? (call.status==="Waiting"?"Needs help":"Waiter on the way") : tickets.length===0 ? "Idle" : fresh ? "New order" : `${tickets.length} active`;
        return `<button class="table ${fresh?"new":""} ${call?"help":""}" data-table="${table}" aria-pressed="${selected===table}">
            <span class="table-shape" aria-hidden="true">T${table}</span><span>Table ${table}</span><small>${summary}</small></button>`;
    }).join("");
    document.querySelector("#active-count").textContent = active.length;
    document.querySelector("#open-tables").textContent = new Set(active.map(order=>order.table_no)).size;
    document.querySelector("#ticket-title").textContent = selected ? "Table "+selected+" orders" : "Kitchen orders";
    document.querySelector("#all-tables").hidden = !selected;
    document.querySelector("#tickets").innerHTML = queue.map(ticket).join("") || '<p class="blank">No active orders.</p>';
    document.querySelector("#recent-title").textContent = selected ? "Recent orders · Table "+selected : "Recent orders";
    const clearRecent = document.querySelector("#clear-recent");
    clearRecent.hidden = !selected || !recent.length;
    clearRecent.textContent = selected ? "Clear recent orders · Table "+selected : "Clear recent orders";
    document.querySelector("#recent-orders").innerHTML = recent.map(ticket).join("") || '<p class="blank">No completed orders yet.</p>';
}
async function refresh() {
    const [latest, requests] = await Promise.all([api("/api/admin/orders"),api("/api/admin/waiter")]);
    const data = JSON.stringify([latest,requests]);
    if (data===snapshot) return;
    snapshot = data;
    orders = latest;
    calls = requests;
    paint();
    paintCalls();
}
async function render() {
    state = await api("/api/auth/state");
    snapshot = "";
    if (!state.admin) {
        app.innerHTML = `<div class="staff-intro"><p class="eyebrow"><span class="status-dot"></span> STAFF ACCESS</p><h1>Kitchen dashboard.</h1></div>
            <form class="card auth">${state.owner?"":'<label>Admin access key<input name="key" required type="password" autocomplete="current-password"></label>'}<button>${state.owner?"Continue as site owner":"Admin sign-in"}</button></form>`;
        return;
    }
    app.innerHTML = `<div class="staff-intro"><div><p class="eyebrow"><span class="status-dot"></span> FLOOR &amp; KITCHEN</p><h1>Kitchen dashboard.</h1></div><button class="secondary" data-logout>Sign out</button></div>
        <div class="metrics"><div><span>Active tables</span><strong id="open-tables">0</strong></div><div><span>Open orders</span><strong id="active-count">0</strong></div></div>
        <section class="floor-panel" aria-labelledby="floor-title"><div class="panel-heading"><h2 id="floor-title">Dining floor</h2><span class="eyebrow">6 TABLES</span></div>
        <div id="tables" class="floor" aria-label="Filter orders by table"></div></section>
        <section class="waiter-queue" id="waiter-calls" aria-labelledby="waiter-heading" hidden><div class="panel-heading"><h2 id="waiter-heading">Waiter calls <span class="badge" id="waiter-count" role="status">0</span></h2></div>
        <div id="waiter-list" class="waiter-list"></div></section>
        <section class="queue" aria-labelledby="ticket-title"><div class="panel-heading"><h2 id="ticket-title">Kitchen orders</h2><button class="secondary" id="all-tables" hidden>Show all tables</button></div>
        <div class="tickets" id="tickets"></div></section>
        <section class="queue" aria-labelledby="recent-title"><div class="panel-heading"><h2 id="recent-title">Recent orders</h2><button class="secondary" id="clear-recent" hidden>Clear recent orders</button></div>
        <div class="tickets" id="recent-orders"></div></section>`;
    await refresh();
}
const editor = document.createElement("dialog");
editor.className="order-editor";
editor.setAttribute("aria-labelledby","edit-title");
document.body.append(editor);

function paintEditor() {
    const available=catalog.filter(item=>Number.isFinite(item.price) && item.price>0 && !draft.lines.some(line=>line.itemId===item.id || (line.name===item.name && line.price===item.price)));
    editor.innerHTML=`<form id="edit-form"><div class="panel-heading"><h2 id="edit-title">Edit ${escape(draft.order.guest_name || "guest")} · Table ${draft.order.table_no}</h2>
        <button type="button" class="secondary" data-close-editor>Close</button></div>
        <div class="edit-lines">${draft.lines.map((line,index)=>`<div class="edit-line">
            <strong>${escape(line.name)}</strong><label>Qty<input type="number" required min="1" max="10000" step="1" data-quantity="${index}" value="${escape(line.quantity)}" aria-label="Quantity for ${escape(line.name)}"></label>
            <button type="button" class="secondary" data-remove="${index}" aria-label="Remove ${escape(line.name)}">Remove</button></div>`).join("") || '<p class="blank">This order has no items.</p>'}</div>
        ${available.length ? `<div class="edit-add"><label>Add a dish<select id="new-dish"><option value="">Choose a dish</option>${available.map(item=>`<option value="${escape(item.id)}">${escape(item.name)}</option>`).join("")}</select></label>
        <button type="button" class="secondary" data-add-item>Add item</button></div>` : ""}
        ${draft.lines.length ? "" : '<label class="edit-confirm"><input type="checkbox" name="cancel" required> Cancel this order and move it to Recent orders</label>'}
        <p id="editor-error" class="edit-error" role="status"></p>
        <button type="submit">${draft.lines.length?"Save changes":"Cancel order"}</button></form>`;
}
async function openEditor(id) {
    const order=orders.find(entry=>entry.id===id && isActive(entry));
    if (!order) return;
    catalog ||= await api("/api/menu");
    draft={order,lines:order.items.map((item,line)=>({...item,line}))};
    paintEditor();
    editor.showModal();
}
editor.addEventListener("input",event=>{
    const index=event.target.dataset.quantity;
    if (index!==undefined) draft.lines[index].quantity=event.target.value;
});
editor.addEventListener("click",event=>{
    const button=event.target.closest("button");
    if (!button || pending) return;
    if (button.hasAttribute("data-close-editor")) { editor.close(); return; }
    if (button.dataset.remove!==undefined) {
        const index=Number(button.dataset.remove);
        draft.lines.splice(index,1);
        paintEditor();
        (editor.querySelector(`[data-remove="${index}"]`) || editor.querySelector("select") || editor.querySelector("button[type=submit]")).focus();
    } else if (button.hasAttribute("data-add-item")) {
        const select=editor.querySelector("#new-dish");
        const item=catalog.find(entry=>entry.id===select.value);
        if (!item) { select.focus(); return; }
        draft.lines.push({itemId:item.id,name:item.name,price:item.price,quantity:1});
        paintEditor();
        editor.querySelector(`[data-quantity="${draft.lines.length-1}"]`).focus();
    }
});
editor.addEventListener("cancel",event=>{if (pending) event.preventDefault();});
editor.addEventListener("close",()=>{
    if (draft) app.querySelector(`[data-edit="${draft.order.id}"]`)?.focus();
    draft=null;
});
editor.addEventListener("submit",async event=>{
    event.preventDefault();
    if (!draft || pending) return;
    const {order,lines}=draft;
    const button=event.submitter;
    pending=true;
    button.disabled=true;
    let saved=false;
    try {
        await api("/api/admin/orders/"+order.id+"/items","PATCH",{
            revision:order.revision,
            cancel:new FormData(event.target).has("cancel"),
            lines:lines.map(item=>({line:item.line,itemId:item.itemId,quantity:Number(item.quantity)}))
        });
        saved=true;
        editor.close();
        await refresh();
        app.querySelector(`[data-edit="${order.id}"]`)?.focus();
        notice(lines.length?"Order updated.":"Order cancelled.");
    } catch(error) {
        if (saved) notice("Order saved. The dashboard will refresh shortly.");
        else editor.querySelector("#editor-error").textContent=error.message;
    } finally {
        pending=false;
        if (button.isConnected) button.disabled=false;
    }
});
app.addEventListener("submit",async event=>{
    event.preventDefault();
    if (pending) return;
    pending = true;
    try {
        await api("/api/auth/admin","POST",Object.fromEntries(new FormData(event.target)));
        await render();
    } catch(error) { notice(error.message); }
    finally { pending = false; }
});
app.addEventListener("click",async event=>{
    const button = event.target.closest("button");
    if (!button || pending) return;
    if (button.dataset.dismissRecent || button.id==="clear-recent") {
        const id=button.dataset.dismissRecent;
        const table=selected;
        if (!id && (!table || !window.confirm(`Clear recent orders for Table ${table}?`))) return;
        pending=true;
        button.disabled=true;
        try {
            await api("/api/admin/orders/recent"+(id?"/"+id:""),"PATCH",id?{}:{table});
            await refresh();
            notice(id ? "Removed from Recent orders." : `Recent orders cleared for Table ${table}.`);
        } catch(error) { notice(error.message); }
        finally {
            pending=false;
            if (button.isConnected) button.disabled=false;
        }
        return;
    }
    if (button.dataset.receipt) {
        pending=true;
        button.disabled=true;
        try {
            const order=await api("/api/admin/orders/"+button.dataset.receipt+"/receipt");
            openStaffBill(order);
        } catch(error) { notice(error.message); }
        finally {
            pending=false;
            if (button.isConnected) button.disabled=false;
        }
        return;
    }
    if (button.dataset.edit) {
        await openEditor(Number(button.dataset.edit)).catch(error=>notice(error.message));
        return;
    }
    if (button.dataset.table || button.id==="all-tables") {
        const table=Number(button.dataset.table || 0);
        selected=selected===table ? 0 : table;
        paint();
        document.querySelector(`[data-table="${table}"]`)?.focus();
        return;
    }
    const {logout,status,order,revision,call,callStatus} = button.dataset;
    if (logout===undefined && !status && !call) return;
    pending=true;
    button.disabled=true;
    try {
        if (logout!==undefined) {
            await api("/api/auth/logout","POST",{role:"admin"});
            await render();
        } else if (call) {
            await api("/api/admin/waiter/"+call,"PATCH",{status:callStatus});
            await refresh();
        } else {
            await api("/api/admin/orders/"+order+"/status","PATCH",{status,revision:Number(revision)});
            await refresh();
        }
    } catch(error) { notice(error.message); }
    finally {
        pending=false;
        if (button.isConnected) button.disabled=false;
    }
});
render().catch(error=>{app.textContent=error.message;}).finally(()=>app.removeAttribute("aria-busy"));
setInterval(()=>{
    if (!pending && state?.admin) refresh().catch(error=>notice(error.message));
},3000);

setInterval(updateTimers,1000);
