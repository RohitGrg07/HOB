import * as THREE from "/three.module.min.js";

function mountRoom(host, controls) {
    const renderer = new THREE.WebGLRenderer({antialias:true});
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    host.append(renderer.domElement);
    const scene=new THREE.Scene();
    scene.background=new THREE.Color(0xc7b8a8);
    const camera=new THREE.PerspectiveCamera(43,1,.1,65);
    const material=(color,options={})=>new THREE.MeshStandardMaterial({color,roughness:.68,...options});
    const brass=material(0xb78745,{metalness:.65,roughness:.3});
    const cream=material(0xeadccb), marble=material(0xf8f0df), plum=material(0x7b6974);
    const oak=[0x71513e,0x7b5944,0x84624c,0x765641].map(color=>material(color));
    const glass=material(0xc8dcd8,{roughness:.2});
    const glow=new THREE.MeshBasicMaterial({color:0xffe6b9});
    const green=[material(0x3e6040),material(0x617548)];
    function mesh(geometry,surface,x,y,z,parent=scene) {
        const object=new THREE.Mesh(geometry,surface);
        object.position.set(x,y,z);
        parent.add(object);
        return object;
    }
    const box=(w,h,d,m,x,y,z,p)=>mesh(new THREE.BoxGeometry(w,h,d),m,x,y,z,p);
    const cylinder=(r,h,m,x,y,z,p)=>mesh(new THREE.CylinderGeometry(r,r,h,32),m,x,y,z,p);
    scene.add(new THREE.HemisphereLight(0xfff5e6,0x846951,2.4));
    const sun=new THREE.DirectionalLight(0xffecd2,3);
    sun.position.set(5,7,1);
    scene.add(sun);
    box(13,.18,11,oak[0],0,-.1,0);
    for(let i=0;i<24;i++) for(let j=0;j<6;j++)
        box(.53,.025,1.79,oak[(i*3+j*7+(i*j)%3)%4],(i-11.5)*.54,.01,(j-2.5)*1.8);
    box(13,4.5,.2,cream,0,2.25,-5.5);
    box(.18,4.5,10.5,cream,-6.45,2.25,-.2);
    box(4.7,3.8,.14,glass,0,2,-5.36);
    for(let i=-2;i<=2;i++) box(.035,3.8,.06,brass,i*.92,2,-5.25);
    for(let i=0;i<3;i++) box(3.6,.05,.38,brass,0,1.6+i*.64,-5.03);
    box(4.9,1.05,.72,cream,0,.53,-4.9);
    box(5,.09,.8,marble,0,1.085,-4.9);
    for(const x of [-5.3,5.3]) {
        for(const z of [-3.95,1.65]) {
            cylinder(.21,4.25,brass,x,2.15,z);
            cylinder(.35,.14,brass,x,.09,z);
            cylinder(.34,.17,brass,x,4.28,z);
            for(let flute=0;flute<10;flute++){
                const a=flute*Math.PI/5;
                cylinder(.022,4.06,brass,x+.208*Math.cos(a),2.15,z+.208*Math.sin(a));
            }
        }
        for(const z of [-4.7,3.9]) {
            cylinder(.28,.4,cream,x,.2,z);
            for(let leaf=0;leaf<9;leaf++){
                const a=leaf*2.4;
                const part=mesh(new THREE.SphereGeometry(1,10,8),green[leaf%2],x+.37*Math.cos(a),.63+leaf*.093,z+.35*Math.sin(a));
                part.scale.set(.15,.44,.095);
                part.rotation.z=Math.cos(a)*.63;
                part.rotation.x=Math.sin(a)*.63;
            }
        }
    }
    for(let i=0;i<27;i++) box(.045,3.9,.055,glass,6.3,2.1,-5+i*.39);
    for(const [x,z] of [[-3,-2.8],[0,-3.8],[3,-2.8]]) {
        cylinder(.025,.58,brass,x,4,z);
        mesh(new THREE.TorusGeometry(.58,.035,8,48),glow,x,3.65,z).rotation.x=Math.PI/2;
        for(let bulb=0;bulb<6;bulb++){
            const a=bulb*Math.PI/3;
            mesh(new THREE.SphereGeometry(.085,12,8),glow,x+.53*Math.cos(a),3.61,z+.53*Math.sin(a));
        }
    }

    const tables=[];
    const targets=[];
    const numberCanvas=document.createElement("canvas");
    numberCanvas.width=128; numberCanvas.height=128;
    for(let index=0;index<6;index++){
        const table=new THREE.Group();
        table.position.set(((index%3)-1)*3.35,0,index<3?-2.36:2.05);
        scene.add(table);
        const top=cylinder(.86,.095,marble,0,.84,0,table);
        top.userData.table=index+1;
        targets.push(top);
        cylinder(.18,.76,brass,0,.43,0,table);
        cylinder(.42,.06,brass,0,.08,0,table);
        for(let i=0;i<4;i++){
            const chair=new THREE.Group();
            chair.rotation.y=i*Math.PI/2+Math.PI/4;
            table.add(chair);
            box(.52,.12,.5,plum,0,.43,1.12,chair);
            box(.52,.43,.09,plum,0,.69,1.36,chair);
            for(const x of [-.19,.19]) for(const z of [.94,1.31]) cylinder(.022,.37,brass,x,.22,z,chair);
            cylinder(.12,.025,cream,0,.899,.58,chair);
            cylinder(.034,.09,glass,.15,.93,.58,chair);
        }
        const context=numberCanvas.getContext("2d");
        context.clearRect(0,0,128,128);
        context.fillStyle="#fff7e8";
        context.beginPath();context.arc(64,64,57,0,Math.PI*2);context.fill();
        context.fillStyle="#302019";context.font="700 66px Arial";context.textAlign="center";context.textBaseline="middle";
        context.fillText(String(index+1),64,67);
        const texture=new THREE.CanvasTexture(numberCanvas.cloneNode());
        texture.image.getContext("2d").drawImage(numberCanvas,0,0);
        texture.colorSpace=THREE.SRGBColorSpace;
        const label=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false}));
        label.position.set(0,1.24,0);label.scale.set(.53,.53,1);
        table.add(label);
        label.userData.table=index+1;
        targets.push(label);
        const ring=mesh(new THREE.TorusGeometry(.9,.038,10,48),new THREE.MeshBasicMaterial({color:0xebac66}),0,.895,0,table);
        ring.rotation.x=Math.PI/2;
        tables.push(ring);
    }
    function draw() {
        if (!host.isConnected) return;
        const {width,height}=host.getBoundingClientRect();
        if (!width || !height) return;
        camera.aspect=width/height;
        camera.fov=camera.aspect<1.4?54:43;
        camera.position.set(0,5.8,camera.aspect<1.4?14.5:12.1);
        camera.lookAt(0,1.12,-.6);
        camera.updateProjectionMatrix();
        renderer.setSize(width,height,false);
        for(const [i,ring] of tables.entries()){
            const button=controls.querySelector(`[data-table="${i+1}"]`);
            ring.visible=!!button && (button.matches(".new,.help") || button.getAttribute("aria-pressed")==="true");
            ring.material.color.set(button?.classList.contains("help")?0xff7149:button?.getAttribute("aria-pressed")==="true"?0x5ed6aa:0xebac66);
        }
        renderer.render(scene,camera);
    }
    const ray=new THREE.Raycaster(), point=new THREE.Vector2();
    function pick(event) {
        const rect=renderer.domElement.getBoundingClientRect();
        point.set(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height);
        ray.setFromCamera(point,camera);
        return ray.intersectObjects(targets,false)[0]?.object.userData.table;
    }
    renderer.domElement.addEventListener("pointermove",event=>{renderer.domElement.style.cursor=pick(event)?"pointer":"default";});
    renderer.domElement.addEventListener("click",event=>{
        const number=pick(event);
        if(number) controls.querySelector(`[data-table="${number}"]`)?.click();
    });
    const resize=new ResizeObserver(draw);resize.observe(host);
    const status=new MutationObserver(draw);status.observe(controls,{childList:true});
    draw();
    return ()=>{
        resize.disconnect();status.disconnect();
        scene.traverse(object=>{
            object.geometry?.dispose();
            object.material?.map?.dispose();
            object.material?.dispose();
        });
        renderer.dispose();
    };
}

const app=document.querySelector("#app");
let current,dispose;
function syncRoom(){
    const controls=app.querySelector("#tables");
    if(controls===current) return;
    dispose?.();
    current=controls;
    if(!controls) return;
    const host=document.createElement("div");
    host.className="dining-room";
    host.setAttribute("aria-hidden","true");
    controls.before(host);
    try { dispose=mountRoom(host,controls); }
    catch(error) { host.remove(); console.info("3D dining room unavailable.",error); }
}
new MutationObserver(syncRoom).observe(app,{childList:true,subtree:true});
syncRoom();
