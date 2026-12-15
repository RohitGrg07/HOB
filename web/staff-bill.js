const billMoney=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2});
const billEscape=text=>String(text).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const billDate=order=>new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(new Date(order.created_at));

function billPdf(pages) {
    const encoder=new TextEncoder();
    const chunks=[], offsets=[0];
    let length=0;
    const append=part=>{
        const bytes=typeof part==="string"?encoder.encode(part):part;
        chunks.push(bytes);
        length+=bytes.byteLength;
    };
    const object=(id,body)=>{
        offsets[id]=length;
        append(id+" 0 obj\n");
        body();
        append("\nendobj\n");
    };
    append("%PDF-1.4\n");
    object(1,()=>append("<< /Type /Catalog /Pages 2 0 R >>"));
    const kids=pages.map((_,index)=>(3+index*3)+" 0 R");
    object(2,()=>append("<< /Type /Pages /Count "+pages.length+" /Kids ["+kids.join(" ")+"] >>"));
    pages.forEach(({bytes,width,height},index)=>{
        const page=3+index*3, image=page+1, stream=page+2;
        const drawing="q 595 0 0 842 0 0 cm /Receipt Do Q\n";
        object(page,()=>append(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Receipt ${image} 0 R >> >> /Contents ${stream} 0 R >>`));
        object(image,()=>{
            append(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
            append(bytes);
            append("\nendstream");
        });
        object(stream,()=>append(`<< /Length ${drawing.length} >>\nstream\n${drawing}endstream`));
    });
    const xref=length;
    append("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
    for (const offset of offsets.slice(1)) append(String(offset).padStart(10,"0")+" 00000 n \n");
    append("trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
    return chunks;
}
function wrapBillText(ctx,text,maxWidth) {
    const lines=[];
    let line="";
    for (const word of text.split(/\s+/)) {
        if (line && ctx.measureText(line+" "+word).width>maxWidth) {
            lines.push(line);
            line="";
        }
        line+=(line?" ":"")+word;
    }
    return [...lines,line];
}
function renderBillPages(order) {
    const pages=[];
    let canvas, ctx, y;
    const write=(value,x,top,size=20,bold=false)=>{
        ctx.font=`${bold?700:400} ${size}px Arial, sans-serif`;
        ctx.fillText(value,x,top);
    };
    const rule=top=>{
        ctx.strokeStyle="#d7d4e3";
        ctx.beginPath(); ctx.moveTo(52,top); ctx.lineTo(742,top); ctx.stroke();
    };
    const finish=()=>{
        write("Page "+(pages.length+1),52,1065,16);
        const encoded=canvas.toDataURL("image/jpeg",.94).split(",")[1];
        pages.push({bytes:Uint8Array.from(atob(encoded),char=>char.charCodeAt(0)),width:canvas.width,height:canvas.height});
    };
    const start=()=>{
        canvas=document.createElement("canvas");
        canvas.width=1588;
        canvas.height=2246;
        ctx=canvas.getContext("2d");
        ctx.scale(2,2);
        ctx.fillStyle="#ffffff"; ctx.fillRect(0,0,794,1123);
        ctx.fillStyle="#272471"; ctx.fillRect(0,0,794,12);
        ctx.fillStyle="#1e1a2b";
        ctx.textBaseline="top";
        write("House of Bamboo",52,54,39,true);
        write("Table "+order.table_no+"  ·  Bill "+order.id,52,113,22,true);
        ctx.font="400 21px Arial, sans-serif";
        const guestLines=wrapBillText(ctx,order.guest_name || "Guest",680);
        guestLines.forEach((line,index)=>write(line,52,146+index*26,21));
        const dateY=151+guestLines.length*26;
        write(billDate(order),52,dateY,19);
        rule(dateY+35);
        write("Item",52,dateY+49,19,true);
        write("Qty",550,dateY+49,19,true);
        ctx.textAlign="right"; write("Amount",742,dateY+49,19,true); ctx.textAlign="left";
        y=dateY+85;
    };
    start();
    for (const item of order.items) {
        ctx.font="400 20px Arial, sans-serif";
        const lines=wrapBillText(ctx,item.name,470);
        const height=Math.max(44,lines.length*26+14);
        if (y+height>1015) { finish(); start(); }
        lines.forEach((line,index)=>write(line,52,y+index*26));
        write(String(item.quantity),550,y);
        ctx.textAlign="right"; write(billMoney.format(item.price*item.quantity),742,y); ctx.textAlign="left";
        y+=height;
    }
    if (y+90>1015) { finish(); start(); }
    rule(y);
    write("Total",52,y+18,27,true);
    ctx.textAlign="right"; write(billMoney.format(order.total),742,y+18,27,true); ctx.textAlign="left";
    write("Payment status: "+staffBillPayment(order),52,y+56,18);
    finish();
    return pages;
}
const staffBillPayment=order=>order.payment_status+(order.payment_method?" · "+order.payment_method:"");
function openStaffBill(order) {
    const makeFile=value=>new File(billPdf(renderBillPages(value)),`HOB-Bill-${value.id}.pdf`,{type:"application/pdf"});
    let file=makeFile(order);
    let url=URL.createObjectURL(file);
    const dialog=document.createElement("dialog");
    dialog.className="staff-bill-dialog";
    dialog.setAttribute("aria-label","Print and WhatsApp");
    const phone=order.guest_phone && /^[1-9]\d{7,14}$/.test(order.guest_phone)?order.guest_phone:null;
    const canShare=!!navigator.canShare?.({files:[file]});
    const methods=["UPI","Card","Cash"];
    dialog.innerHTML=`<div class="panel-heading bill-dialog-controls"><h2>Print and WhatsApp</h2><button type="button" class="secondary" data-close-staff-bill>Close</button></div>
        <article class="staff-print"><h2>House of Bamboo</h2><p>Table ${order.table_no} · Bill ${order.id}<br>${billEscape(order.guest_name || "Guest")}<br>${billEscape(billDate(order))}</p>
        <table><thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">Amount</th></tr></thead>
        <tbody>${order.items.map(item=>`<tr><td>${billEscape(item.name)}</td><td>${item.quantity}</td><td>${billMoney.format(item.price*item.quantity)}</td></tr>`).join("")}</tbody></table>
        <p class="staff-bill-total"><strong>Total</strong><strong>${billMoney.format(order.total)}</strong></p><p data-payment-print-status>Payment status: ${billEscape(staffBillPayment(order))}</p></article>
        <div class="actions bill-dialog-controls staff-payment-controls"><label class="print-method">Payment method
        <select data-print-method><option value="">Choose method</option>${methods.map(method=>`<option ${order.payment_method===method?"selected":""}>${method}</option>`).join("")}</select></label>
        <button type="button" class="secondary" data-save-staff-payment>Save payment</button></div>
        <p class="subtle bill-dialog-controls" data-cash-print-note ${order.payment_method==="Cash" && order.payment_status==="Pending confirmation"?"":"hidden"}>Printing confirms that staff received the cash.</p>
        <div class="actions bill-dialog-controls"><button type="button" data-print-staff-bill>Print bill</button>
        <a class="button secondary" href="${url}" download="${file.name}" data-download-staff-bill>Download PDF</a>
        ${canShare?'<button type="button" class="secondary" data-share-staff-bill>Share PDF</button>':""}
        ${phone?`<a class="button secondary" href="https://wa.me/${phone}" target="_blank" rel="noopener noreferrer">Open WhatsApp</a>`:""}</div>
        <p class="subtle bill-share-help">${phone?`Send to +${phone}. ${canShare?"Choose WhatsApp and select this recipient, or download and attach the PDF in their chat.":"Download the PDF, open WhatsApp, and attach it to the chat."}`:canShare?"Choose WhatsApp and select the recipient to share the PDF.":"Download the PDF and attach it to the recipient’s WhatsApp chat."}</p>
        <p class="bill-dialog-controls" role="status" data-staff-share-status></p>`;
    dialog.querySelector("[data-close-staff-bill]").addEventListener("click",()=>dialog.close());
    const printButton=dialog.querySelector("[data-print-staff-bill]");
    const saveButton=dialog.querySelector("[data-save-staff-payment]");
    const selector=dialog.querySelector("[data-print-method]");
    const status=dialog.querySelector("[data-staff-share-status]");
    let busy=false;
    function refreshPaymentControls() {
        saveButton.disabled=busy || !selector.value || (order.payment_status==="Paid" && order.payment_method===selector.value);
        printButton.disabled=busy;
        selector.disabled=busy;
        dialog.querySelector("[data-cash-print-note]").hidden=!(
            order.payment_method==="Cash" && order.payment_status==="Pending confirmation" && selector.value==="Cash"
        );
    }
    async function updateBill(print) {
        if (busy) return;
        busy=true;
        refreshPaymentControls();
        status.textContent="";
        try {
            const selected=selector.value;
            const record=selected && (!print || selected!==order.payment_method);
            const path="/api/admin/orders/"+order.id+"/receipt/";
            if (record) {
                order=await api(path+"payment","PATCH",{method:selected,previousMethod:order.payment_method,previousStatus:order.payment_status});
            } else if (print) {
                order=await api(path+"print","PATCH",{
                    method:order.payment_method || "Cash",
                    confirmCash:order.payment_method==="Cash" && order.payment_status==="Pending confirmation"
                });
            }
            if (!dialog.open) return;
            selector.value=methods.includes(order.payment_method)?order.payment_method:"";
            dialog.querySelector("[data-payment-print-status]").textContent="Payment status: "+staffBillPayment(order);
            file=makeFile(order);
            URL.revokeObjectURL(url);
            url=URL.createObjectURL(file);
            dialog.querySelector("[data-download-staff-bill]").href=url;
            if (print) window.print();
            else status.textContent="Payment saved. The customer’s bill will update automatically.";
        } catch(error) { status.textContent=error.message; }
        finally {
            busy=false;
            refreshPaymentControls();
        }
    }
    selector.addEventListener("change",refreshPaymentControls);
    saveButton.addEventListener("click",()=>updateBill(false));
    printButton.addEventListener("click",()=>updateBill(true));
    refreshPaymentControls();
    dialog.querySelector("[data-share-staff-bill]")?.addEventListener("click",async()=>{
        try { await navigator.share({files:[file],title:"House of Bamboo bill"}); }
        catch(error) {
            if (error.name!=="AbortError") dialog.querySelector("[data-staff-share-status]").textContent="Download the PDF and attach it in WhatsApp.";
        }
    });
    dialog.addEventListener("close",()=>{
        dialog.remove();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
    },{once:true});
    document.body.append(dialog);
    dialog.showModal();
}
