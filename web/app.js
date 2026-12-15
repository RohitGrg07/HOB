const app = document.querySelector("#app");
const message = document.querySelector("#message");
const [, page, identifier] = location.pathname.split("/");
const table = page==="table" ? Number(identifier) : 0;
const token = page==="bill" ? identifier : null;
const validTable = Number.isInteger(table) && table>=1 && table<=6;
const orderPath = "/api/orders/" + encodeURIComponent(token);
const cartKey = "tablefire-cart-"+table;
const guestKeyFor = number => "hob-guest-"+number;
const guestKey = guestKeyFor(table);
const activeKey = number => "tablefire-open-order-"+number;
const money = new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0});
const escape = text => String(text).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let state,menu=[],lastRender="",pending=false,noticeTimer;
let activeOrder=null;
let guestDetails;
try {
    const remembered=JSON.parse(localStorage.getItem(guestKey) || "null");
    if (remembered?.expiresAt>Date.now()) guestDetails=remembered.details;
    else if (remembered) localStorage.removeItem(guestKey);
    if (!guestDetails) {
        const previous=JSON.parse(sessionStorage.getItem(guestKey) || "null");
        if (previous?.name && previous?.phone) rememberGuest(previous);
    }
} catch {}
function rememberGuest(details) {
    guestDetails=details;
    localStorage.setItem(guestKey,JSON.stringify({details,expiresAt:Date.now()+7*24*60*60*1000}));
    sessionStorage.removeItem(guestKey);
}
let editingOrder=false;
let saved;
try { saved = JSON.parse(sessionStorage.getItem(cartKey) || "{}"); }
catch { saved = {}; }
const cart = Object.assign(Object.create(null),saved?.items);
let checkoutId = saved?.checkoutId;

function clearGuestCart(number) {
    sessionStorage.removeItem(guestKeyFor(number));
    sessionStorage.removeItem("tablefire-cart-"+number);
}
function finishPaidSession(order, orderToken) {
    if (order.payment_status!=="Paid" || localStorage.getItem(activeKey(order.table_no))!==orderToken) return false;
    clearGuestCart(order.table_no);
    localStorage.removeItem(guestKeyFor(order.table_no));
    localStorage.removeItem(activeKey(order.table_no));
    return true;
}
function returnToGuestDetails() {
    clearGuestCart(table);
    location.replace("/table/"+table);
}

function storeCart() {
    sessionStorage.setItem(cartKey,JSON.stringify({items:cart,checkoutId}));
}
function notice(text) {
    message.textContent = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(()=>{message.textContent="";},5000);
}
async function api(path,method="GET",data) {
    const options = {method};
    if (data) Object.assign(options,{headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    const response = await fetch(path,options);
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error || "The request failed."),{status:response.status});
    return result;
}
function floor() {
    document.body.classList.add("qr-landing");
    app.innerHTML = `<div class="table-code-grid" aria-label="Choose a table using its QR code">${Array.from({length:6},(_,i)=>{
            const number=i+1;
            const path="/table/"+number;
            const code=qrcode(0,"M");
            code.addData(new URL(path,location.origin).href);
            code.make();
            return `<a class="table-code card" href="${path}"><strong>Table ${number}</strong><img src="${code.createDataURL(5,20)}" alt=""></a>`;
        }).join("")}</div>`;
}
function playWelcome() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const greeting=document.createElement("div");
    greeting.className="entry-greeting";
    greeting.setAttribute("aria-hidden","true");
    greeting.textContent="TASHI DELEK";
    document.body.append(greeting);
    greeting.addEventListener("animationend",()=>greeting.remove(),{once:true});
    setTimeout(()=>greeting.remove(),1800);
}
function dishControls(item) {
    const id=escape(item.id);
    const name=escape(item.name);
    const quantity=cart[item.id] || 0;
    if (!quantity) return `<button class="add-dish" data-item="${id}" data-change="1" aria-label="Add ${name}" ${Number.isFinite(item.price) && item.price>0?"":"disabled"}>+</button>`;
    return `<div class="stepper"><button class="secondary" data-item="${id}" data-change="-1" aria-label="Remove one ${name}">−</button>
        <span aria-label="Quantity in cart">${quantity}</span><button class="secondary" data-item="${id}" data-change="1" aria-label="Add one ${name}" ${quantity>=20?"disabled":""}>+</button></div>`;
}
function paintDish(itemId) {
    const dish=menu.find(item=>item.id===itemId);
    const row=document.querySelector(`.dish-actions[data-dish-id="${CSS.escape(itemId)}"]`);
    if (dish && row) row.innerHTML=dishControls(dish);
}
function renderCart() {
    const selected = menu.filter(item=>cart[item.id]);
    const count = selected.reduce((sum,item)=>sum+cart[item.id],0);
    const total = selected.reduce((sum,item)=>sum+item.price*cart[item.id],0);
    document.querySelector("#cart-items").innerHTML = selected.map(item=>`<div class="line">
        <div><strong>${escape(item.name)}</strong><br><span class="subtle">${money.format(item.price*cart[item.id])}</span></div>
        <div class="stepper"><button class="secondary" data-item="${item.id}" data-change="-1" aria-label="Remove one ${escape(item.name)}">−</button>
        <span>${cart[item.id]}</span><button class="secondary" data-item="${item.id}" data-change="1" aria-label="Add one ${escape(item.name)}" ${cart[item.id]>=20?"disabled":""}>+</button></div></div>`).join("") || '<p class="subtle">Add a dish to start your order.</p>';
    document.querySelector("#total").textContent = money.format(total);
    document.querySelector("#checkout").disabled = !count || pending;
    const mobile = document.querySelector("#mobile-cart");
    mobile.hidden = !count && !activeOrder;
    const billButton = document.querySelector("#view-bill");
    billButton.hidden = !count && !activeOrder;
    billButton.href = "#cart";
    document.querySelector("#menu-toggle").classList.toggle("above-cart",!mobile.hidden);
    mobile.textContent = count ? `View order · ${count} ${count===1?"item":"items"} · ${money.format(total)}` : "View order";
}
let waiterTable, waiterCall, waiterReason="Help", waiterBusy=false, waiterTouched=false, waiterVersion=0;
const waiterPath = () => "/api/tables/"+waiterTable+"/waiter";
const waiterDialog = () => document.querySelector("#waiter-dialog");
function installWaiter(number) {
    if (waiterTable===number) return;
    waiterTable=number;
    document.querySelector("#header-context").insertAdjacentHTML("afterend",`
        <button type="button" id="waiter-open" class="secondary waiter-open" aria-haspopup="dialog"><span class="bell-icon" aria-hidden="true"></span> Call waiter</button>`);
    document.body.insertAdjacentHTML("beforeend",`
        <dialog id="waiter-dialog" class="waiter-dialog" aria-labelledby="waiter-title">
            <div class="panel-heading"><span class="eyebrow">TABLE ${number}</span><button type="button" class="secondary" id="waiter-close">Close</button></div>
            <h2 id="waiter-title">Need <span class="accent">something?</span></h2>
            <button type="button" class="waiter-bell" id="waiter-send"><span class="bell-icon" aria-hidden="true"></span>Call waiter</button>
            <div class="waiter-reasons" aria-label="Request type">${["Water","Napkins","Bill"].map(reason=>`<button type="button" class="secondary" data-waiter-reason="${reason}" aria-pressed="false">${reason}</button>`).join("")}</div>
            <p class="waiter-status subtle" role="status"></p>
        </dialog>`);
    document.querySelector("#waiter-open").addEventListener("click",()=>{
        waiterDialog().showModal();
        syncWaiter().catch(error=>paintWaiter(error.message));
    });
    document.querySelector("#waiter-close").addEventListener("click",()=>waiterDialog().close());
    waiterDialog().querySelector(".waiter-reasons").addEventListener("click",event=>{
        const reason=event.target.closest("button")?.dataset.waiterReason;
        if (!reason || waiterCall || waiterBusy) return;
        waiterReason=waiterReason===reason?"Help":reason;
        paintWaiter();
    });
    document.querySelector("#waiter-send").addEventListener("click",sendWaiter);
    syncWaiter().catch(()=>{});
}
function paintWaiter(error) {
    const dialog=waiterDialog();
    if (!dialog) return;
    const send=dialog.querySelector("#waiter-send");
    send.disabled=!!waiterCall || waiterBusy;
    const label=waiterCall ? (waiterCall.status==="On the way" ? "On the way" : "Request sent") : waiterBusy ? "Sending…" : "Call waiter";
    send.lastChild.textContent=label;
    for (const button of dialog.querySelectorAll("[data-waiter-reason]")) {
        button.disabled=send.disabled;
        button.setAttribute("aria-pressed",(waiterCall?.reason || waiterReason)===button.dataset.waiterReason);
    }
    const status=dialog.querySelector(".waiter-status");
    const detail=waiterCall ? (waiterCall.status==="On the way" ? "A waiter is on the way." : "Staff have been notified.") :
        waiterTouched ? "Your request was handled." : "Tap the bell to send a request.";
    const description=waiterCall?.reason && waiterCall.reason!=="Help" ? waiterCall.reason+" requested. " : "";
    const message=error || description+detail;
    if (status.textContent!==message) status.textContent=message;
    const opener=document.querySelector("#waiter-open");
    opener.classList.toggle("waiting",!!waiterCall);
    opener.lastChild.textContent=waiterCall ? " "+label : " Call waiter";
}
async function syncWaiter() {
    if (!waiterTable || waiterBusy) return;
    const version=++waiterVersion;
    const call=await api(waiterPath());
    if (version!==waiterVersion) return;
    if (waiterCall && !call) waiterReason="Help";
    waiterTouched ||= !!call || !!waiterCall;
    waiterCall=call;
    paintWaiter();
}
async function sendWaiter() {
    if (waiterBusy || waiterCall) return;
    ++waiterVersion;
    waiterBusy=true;
    paintWaiter();
    let error;
    try {
        waiterCall=await api(waiterPath(),"POST",{reason:waiterReason});
        waiterTouched=!!waiterCall;
    } catch(failure) { error=failure.message; }
    finally {
        waiterBusy=false;
        paintWaiter(error);
    }
}

function detailsFields() {
    return `<label>Your name<input name="name" autocomplete="name" maxlength="70" required></label>
        <label>Phone number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="24" placeholder="10-digit number or +country code" required></label>`;
}
function bambooBanner() {
    return `<div class="menu-welcome guest-hero">
        <div class="menu-bamboo menu-bamboo--left" aria-hidden="true"><i></i><i></i><i></i></div><div class="menu-brand"><img src="/hob-logo.jpg" alt="House of Bamboo" width="679" height="455" fetchpriority="high"></div><div class="menu-bamboo menu-bamboo--right" aria-hidden="true"><i></i><i></i><i></i></div></div>`;
}
function showGuestDetails() {
    document.querySelector("#header-context").textContent="TABLE "+table;
    app.innerHTML=`<section class="guest-entry">${bambooBanner()}
        <div class="guest-entry-form bamboo-panel">
        <h1>Welcome<br>To<br>House of Bamboo</h1><p class="lead">Enter your details to open the menu.</p>
        <form data-form="guest-details">${detailsFields()}<button>Continue to menu</button></form></div></section>`;
}
function validGuest(data) {
    const name = data.name?.trim();
    const phone = data.phone?.trim().replace(/[\s().-]/g,"");
    if (!name || name.length>70 || !/^(?:\d{10}|\+[1-9]\d{7,14})$/.test(phone))
        throw new Error("Enter your name and a valid phone number.");
    return {name,phone};
}
async function guest() {
    const linked = new URLSearchParams(location.search).get("order");
    const savedToken = linked || localStorage.getItem(activeKey(table));
    if (savedToken && /^[a-f0-9]{48}$/.test(savedToken)) {
        try {
            const current = await api("/api/orders/"+savedToken);
            if (current.table_no===table && finishPaidSession(current,savedToken)) {
                returnToGuestDetails();
                return;
            }
            if (current.table_no===table && current.payment_status!=="Paid" && current.status!=="Cancelled") {
                const details = !current.guest_name && guestDetails ? await api("/api/orders/"+savedToken+"/contact","PATCH",guestDetails) : current;
                activeOrder = {...details,token:savedToken};
                localStorage.setItem(activeKey(table),savedToken);
            } else if (localStorage.getItem(activeKey(table))===savedToken) localStorage.removeItem(activeKey(table));
        } catch(error) {
            if (error.status!==404) throw error;
            if (localStorage.getItem(activeKey(table))===savedToken) localStorage.removeItem(activeKey(table));
        }
    }
    menu = await api("/api/menu");
    const available=new Set(menu.map(item=>item.id));
    for (const item of Object.keys(cart)) {
        if (!available.has(item)) {
            delete cart[item];
            checkoutId=null;
        }
    }
    storeCart();
    setupTableHeader(table);
    renderMenu();
    if (location.hash==="#menu") document.querySelector("#menu").scrollIntoView();
}
function setupTableHeader(number) {
    document.querySelector("#header-context").textContent = "TABLE "+number;
    installWaiter(number);
    const brand = document.querySelector(".brand");
    brand.href = "/table/"+number+"#menu";
    brand.setAttribute("aria-label","House Of Bamboo menu");
}
function renderMenu() {
    const groups = new Map();
    for (const item of menu) {
        if (!groups.has(item.category)) groups.set(item.category,new Map());
        const sections=groups.get(item.category);
        const name=item.section || "";
        if (!sections.has(name)) sections.set(name,[]);
        sections.get(name).push(item);
    }
    const sections = [...groups].map(([name,items],index)=>({name,items:[...items],id:"category-"+index}));
    const shown = item => Number.isFinite(item.price) && item.price>0;
    app.innerHTML = `${bambooBanner()}
        <div id="menu" class="bamboo-panel" tabindex="-1">
        <div class="menu-heading"><h2>MENU</h2><a class="button bill-button" id="view-bill" href="#cart" hidden><span class="bill-mark" aria-hidden="true"></span>View order</a></div>
        <nav class="section-rail" aria-label="Menu sections">${sections.map(group=>`<a href="#${group.id}">${escape(group.name)}</a>`).join("")}</nav>
        <div class="layout menu-layout"><section aria-label="Menu dishes">
        ${sections.map(group=>`<section class="menu-section menu-category" id="${group.id}" tabindex="-1"><h2>${escape(group.name)}</h2>
        ${group.items.map(([label,items],index)=>`<div class="menu-subgroup" id="${group.id}-section-${index}" tabindex="-1">${label?`<h3>${escape(label)}</h3>`:""}
        ${items.map(item=>`<article class="menu-item">
        <div class="dish-copy"><h3>${escape(item.name)}</h3>${item.description?`<p>${escape(item.description)}</p>`:""}<strong>${shown(item)?money.format(item.price):"Price pending"}</strong></div>
        <div class="dish-actions" data-dish-id="${escape(item.id)}">${dishControls(item)}</div></article>`).join("")}</div>`).join("")}</section>`).join("")}</section>
        <aside class="card cart" id="cart" tabindex="-1"><h2>Your order</h2><div id="placed-order"></div>
        ${activeOrder?'<h3>New items</h3>':""}<div id="cart-items"></div>
        <div class="line total"><strong>${activeOrder?"Additions subtotal":"Total"}</strong><strong id="total"></strong></div><button id="checkout" class="full" disabled>${activeOrder?"Add to order":"Place order"}</button></aside></div></div>
        <button type="button" class="menu-toggle" id="menu-toggle" aria-haspopup="dialog"><svg class="menu-utensils" viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <ellipse cx="7" cy="7" rx="3.6" ry="5"></ellipse><path d="M7 12v10M17 2v6a3.8 3.8 0 0 0 7.6 0V2M20.8 2v20"></path></svg><span>Menu</span></button>
        <dialog class="menu-picker" id="menu-picker" aria-labelledby="menu-picker-title"><div class="picker-heading"><h2 id="menu-picker-title">Jump to a section</h2><button type="button" class="secondary" id="menu-close">Close</button></div>
        <nav aria-label="Menu categories">${sections.map(group=>{
            const count=group.items.reduce((sum,[,items])=>sum+items.length,0);
            const link=`<a data-menu-jump href="#${group.id}"><span>${escape(group.name)}</span><strong>${count}</strong></a>`;
            if (group.items.length<=1) return `<div class="picker-row">${link}</div>`;
            return `<details class="picker-group"><summary><span>${escape(group.name)}</span><strong>${count}</strong></summary>
                <div class="picker-sub">${group.items.map(([name,items],index)=>`<a data-menu-jump href="#${group.id}-section-${index}"><span>${escape(name || "All dishes")}</span><strong>${items.length}</strong></a>`).join("")}</div></details>`;
        }).join("")}</nav></dialog>
        <a class="button mobile-cart" id="mobile-cart" href="#cart" hidden>View order</a>`;
    const picker=document.querySelector("#menu-picker");
    document.querySelector("#menu-toggle").addEventListener("click",()=>picker.showModal());
    document.querySelector("#menu-close").addEventListener("click",()=>picker.close());
    picker.addEventListener("click",event=>{
        const jump=event.target.closest("[data-menu-jump]");
        if (!jump) {
            if (event.target===picker) picker.close();
            return;
        }
        event.preventDefault();
        picker.close();
        const target=document.querySelector(jump.hash);
        history.pushState(null,"",jump.hash);
        target.focus({preventScroll:true});
        target.scrollIntoView();
    });
    renderCart();
    renderPlacedOrder();
}
function renderPlacedOrder() {
    const region=document.querySelector("#placed-order");
    if (!region || !activeOrder) return;
    const order=activeOrder;
    const editable=["Received","Preparing","Ready"].includes(order.status) && order.payment_status==="Unpaid";
    const billLink=`<a class="secondary button" href="/bill/${escape(order.token)}">Open bill</a>`;
    if (editingOrder && editable) {
        region.innerHTML=`<form data-form="order-edit"><p class="subtle">Set a quantity to 0 to remove that dish.</p>
            ${order.items.map((item,index)=>`<label class="guest-edit-line"><span>${escape(item.name)}</span><input type="number" min="0" max="10000" required name="${index}" value="${item.quantity}" aria-label="Quantity for ${escape(item.name)}"></label>`).join("")}
            <div class="actions"><button>Save changes</button><button type="button" class="secondary" data-close-order-edit>Cancel</button></div></form>`;
        return;
    }
    region.innerHTML=`<div class="placed-order"><div class="line"><strong>${escape(order.guest_name || "Guest")}</strong><span class="badge">${escape(order.status)}</span></div>
        <ul class="bill-lines">${order.items.map(item=>`<li><span>${item.quantity} × ${escape(item.name)}</span><strong>${money.format(item.price*item.quantity)}</strong></li>`).join("")}</ul>
        <div class="line total"><strong>Order total</strong><strong>${money.format(order.total)}</strong></div>
        <div class="actions">${editable?'<button type="button" class="secondary" data-edit-placed>Edit order</button>':""}${billLink}</div></div>`;
}
function ticket(order) {
    return `<article class="ticket"><div class="ticket-head"><h3>${escape(order.guest_name || "Guest")} · Table ${order.table_no}</h3><span class="badge">${escape(order.status)}</span></div>
        <ul class="bill-lines">${order.items.map(item=>`<li><span>${item.quantity} × ${escape(item.name)}</span><strong>${money.format(item.price*item.quantity)}</strong></li>`).join("")}</ul>
        <div class="line total"><strong>${money.format(order.total)}</strong><span class="badge payment ${order.payment_status==="Paid"?"payment-paid":order.payment_status==="Pending confirmation"?"payment-pending":""}">${escape(order.payment_status)}${order.payment_method?" · "+escape(order.payment_method):""}</span></div>
        ${order.payment_method==="UPI" && order.payment_reference ? `<p class="subtle">UPI reference ${escape(order.payment_reference)}</p>` : ""}
        </article>`;
}
function payment(order) {
    if (order.status==="Cancelled") return '<p class="lead">This order was cancelled.</p>';
    if (order.status!=="Served" && order.payment_status==="Unpaid")
        return '<section class="card"><h2>Pay after your meal</h2><p class="subtle">Keep this bill open. Payment options will appear when staff close out your meal.</p></section>';
    if (order.payment_status==="Unpaid") return `<section class="card"><h2>How would you like to pay?</h2>
        <div class="actions"><button class="secondary" data-method="Cash">Pay cash</button><button data-method="UPI" ${state.upi?"":"disabled"}>Pay with UPI</button></div>
        ${state.upi?"":'<p class="subtle">UPI is currently unavailable. You can pay staff in cash.</p>'}</section>`;
    if (order.payment_status==="Awaiting transfer" || (order.payment_status==="Pending confirmation" && order.payment_method==="UPI" && order.upi_address && !order.payment_reference)) {
        const uri = "upi://pay?"+new URLSearchParams({pa:order.upi_address,pn:"House Of Bamboo",am:order.total.toFixed(2),cu:"INR",tr:"TF"+order.id,tn:"House Of Bamboo bill "+order.id});
        return `<section class="card"><h2>Pay with UPI</h2><p>Send <strong>${money.format(order.total)}</strong> to <strong>${escape(order.upi_address)}</strong>.</p>
            <a class="button" href="${escape(uri)}">Open UPI app</a>
            <form data-form="reference"><label>12-digit payment reference<input name="reference" required inputmode="numeric" pattern="[0-9]{12}" maxlength="12"></label><button>Submit reference</button></form></section>`;
    }
    if (order.payment_status==="Pending confirmation") return `<p class="lead">${order.payment_method==="Cash"?"Pay cash to staff at your table." : order.payment_method==="UPI" ? "Show this bill to staff if they ask for your payment reference." : "Ask staff to confirm your payment."}</p>`;
    return '<p class="lead">Payment confirmed. Thank you!</p>';
}
async function receipt() {
    const order = await api(orderPath);
    finishPaidSession(order,token);
    const snapshot = JSON.stringify(order);
    if (snapshot===lastRender) return;
    lastRender = snapshot;
    setupTableHeader(order.table_no);
    const canAdd=order.payment_status==="Unpaid" && order.status!=="Cancelled";
    if (order.payment_status!=="Paid" && order.status!=="Cancelled" && localStorage.getItem(guestKeyFor(order.table_no)) && !localStorage.getItem(activeKey(order.table_no))) localStorage.setItem(activeKey(order.table_no),token);
    app.innerHTML = `<div class="receipt guest-receipt">
        ${bambooBanner()}<div class="bamboo-panel bill-panel">
        <header class="bill-heading"><h1>Your bill<span class="accent">.</span></h1></header>
        <div aria-live="polite">${ticket(order)}</div>${payment(order)}<div class="actions"><a class="button secondary" href="/table/${order.table_no}${canAdd?"?order="+token:""}">Back</a></div></div></div>`;
}

async function render() {
    if (token) {
        state = await api("/api/payment-options");
        await receipt();
    } else if (validTable) {
        if (guestDetails) await guest();
        else showGuestDetails();
    }
    else floor();
}
app.addEventListener("submit",async event=>{
    event.preventDefault();
    if (pending) return;
    const formType=event.target.dataset.form;
    if (formType==="guest-details") {
        const button=event.submitter;
        pending=true;
        if (button) button.disabled=true;
        try {
            const details=validGuest(Object.fromEntries(new FormData(event.target)));
            rememberGuest(details);
            await guest();
            if (document.querySelector("#menu")) playWelcome();
        } catch(error) { notice(error.message); }
        finally {
            pending=false;
            if (button?.isConnected) button.disabled=false;
            if (document.querySelector("#checkout")) renderCart();
        }
        return;
    }
    if (event.target.dataset.form==="order-edit" && activeOrder) {
        const order=activeOrder;
        const lines=[...new FormData(event.target)].map(([line,quantity])=>({line:Number(line),quantity:Number(quantity)})).filter(entry=>entry.quantity>0);
        if (!lines.length && !window.confirm("Remove every dish and cancel this order?")) return;
        const button=event.submitter;
        pending=true;
        button.disabled=true;
        try {
            const updated=await api("/api/orders/"+order.token+"/items","PATCH",{revision:order.revision,lines,cancel:!lines.length});
            editingOrder=false;
            activeOrder={...updated,token:order.token};
            if (updated.status==="Cancelled") {
                localStorage.removeItem(activeKey(table));
                activeOrder=null;
            }
            pending=false;
            renderMenu();
            document.querySelector("#cart").focus({preventScroll:true});
            notice(lines.length?"Order updated.":"Order cancelled.");
        } catch(error) {
            notice(error.message);
            if (error.status===409) {
                try {
                    const latest=await api("/api/orders/"+order.token);
                    activeOrder={...latest,token:order.token};
                    editingOrder=false;
                    renderPlacedOrder();
                } catch {}
            }
        } finally {
            pending=false;
            if (button.isConnected) button.disabled=false;
        }
        return;
    }
    if (event.target.dataset.form!=="reference") return;
    pending = true;
    if (event.submitter) event.submitter.disabled = true;
    try {
        await api(orderPath+"/payment","PATCH",Object.fromEntries(new FormData(event.target)));
        await receipt();
    } catch(error) { notice(error.message); }
    finally {
        pending = false;
        if (event.submitter?.isConnected) event.submitter.disabled = false;
    }
});
app.addEventListener("click",async event=>{
    const button = event.target.closest("button");
    if (!button || pending) return;
    if (button.hasAttribute("data-edit-placed") || button.hasAttribute("data-close-order-edit")) {
        editingOrder=button.hasAttribute("data-edit-placed");
        renderPlacedOrder();
        document.querySelector(editingOrder ? "#placed-order input" : "[data-edit-placed]")?.focus();
        return;
    }
    const {item,change,method} = button.dataset;
    if (item) {
        cart[item] = Math.max(0,Math.min(20,(cart[item]||0)+Number(change)));
        if (!cart[item]) delete cart[item];
        checkoutId = null;
        storeCart();
        const fromDish=!!button.closest(".dish-actions");
        renderCart();
        paintDish(item);
        if (fromDish) document.querySelector(`.dish-actions[data-dish-id="${CSS.escape(item)}"] button[data-change="${change}"]:not(:disabled)`)?.focus();
        else if (!button.isConnected) (app.querySelector(`#cart-items [data-item="${item}"][data-change="${change}"]:not(:disabled)`) || app.querySelector(`.menu-item [data-item="${item}"]`))?.focus();
        return;
    }
    if (!method && button.id!=="checkout") return;
    pending = true;
    button.disabled = true;
    try {
        if (method) {
            await api(orderPath+"/payment","PATCH",{method});
            await receipt();
        } else {
            checkoutId ||= Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,"0")).join("");
            storeCart();
            const placed = await api("/api/orders","POST",{table,items:cart,token:checkoutId,previousOrder:activeOrder?.token,guest:guestDetails});
            localStorage.setItem(activeKey(table),placed.token);
            const wasAddition = !!activeOrder;
            activeOrder = placed;
            editingOrder = false;
            for (const item of Object.keys(cart)) delete cart[item];
            checkoutId = null;
            sessionStorage.removeItem(cartKey);
            pending = false;
            renderMenu();
            document.querySelector("#cart").focus({preventScroll:true});
            notice(wasAddition ? "Items added to your order." : "Order sent to the kitchen.");
        }
    } catch(error) { notice(error.message); }
    finally {
        pending = false;
        if (button.isConnected) button.disabled = false;
    }
});
render().catch(error=>{app.textContent=error.message;}).finally(()=>app.removeAttribute("aria-busy"));
let checkingPayment=false;
async function checkPayment() {
    if (pending || checkingPayment) return;
    const trackedOrder=validTable && guestDetails && localStorage.getItem(activeKey(table));
    if (!trackedOrder && !(token && state && document.activeElement?.tagName!=="INPUT")) return;
    checkingPayment=true;
    try {
        if (trackedOrder) {
            const order=await api("/api/orders/"+encodeURIComponent(trackedOrder));
            if (order.table_no===table && finishPaidSession(order,trackedOrder)) returnToGuestDetails();
        } else await receipt();
    } catch(error) {
        if (token) notice(error.message);
    } finally {
        checkingPayment=false;
    }
}
if (token || validTable) {
    setInterval(checkPayment,2000);
    document.addEventListener("visibilitychange",()=>{
        if (document.visibilityState==="visible") checkPayment();
    });
}
window.addEventListener("storage",event=>{
    if (validTable && guestDetails && event.key===guestKey && event.newValue===null &&
        !localStorage.getItem(guestKey)) returnToGuestDetails();
});

setInterval(()=>syncWaiter().catch(()=>{}),3000);
