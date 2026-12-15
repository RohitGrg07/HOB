import { createServer } from "node:http";
import { Readable } from "node:stream";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import { route } from "../worker.mjs";

const read = path => readFileSync(new URL(path,import.meta.url),"utf8").replace(/^\ufeff/,"");
const database = new DatabaseSync(process.env.TABLEFIRE_DB || new URL("./tablefire.sqlite3",import.meta.url));
const migrate = name => read("../drizzle/"+name).replace("CREATE TABLE orders","CREATE TABLE IF NOT EXISTS orders");
database.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;");
database.exec("BEGIN IMMEDIATE");
try {
    database.exec(migrate("0000_orders.sql"));
    if (database.prepare("PRAGMA user_version").get().user_version < 1) {
        database.exec(migrate("0001_accounts_payments.sql"));
        database.exec("PRAGMA user_version=1");
    }
    if (database.prepare("PRAGMA user_version").get().user_version < 2) {
        database.exec(migrate("0002_order_additions.sql"));
        database.exec("PRAGMA user_version=2");
    }
    if (database.prepare("PRAGMA user_version").get().user_version < 3) {
        database.exec(migrate("0003_waiter_calls.sql"));
        database.exec("PRAGMA user_version=3");
    }
    if (database.prepare("PRAGMA user_version").get().user_version < 4) {
        database.exec(migrate("0004_order_completion.sql"));
        database.exec("PRAGMA user_version=4");
    }
    if (database.prepare("PRAGMA user_version").get().user_version < 5) {
        database.exec(migrate("0005_hidden_recent.sql"));
        database.exec("PRAGMA user_version=5");
    }
    if (database.prepare("PRAGMA user_version").get().user_version < 6) {
        database.exec(migrate("0006_guest_details.sql"));
        database.exec("PRAGMA user_version=6");
    }
    database.exec("COMMIT");
} catch(error) {
    database.exec("ROLLBACK");
    throw error;
}
const publicOrigin = process.env.TABLEFIRE_PUBLIC_ORIGIN ? new URL(process.env.TABLEFIRE_PUBLIC_ORIGIN).origin : null;
const env = {
    PUBLIC_ORIGIN:publicOrigin,
    ADMIN_KEY:process.env.TABLEFIRE_STAFF_KEY || randomBytes(16).toString("hex"),
    DB:{batch: statements => Promise.all(statements.map(statement=>statement.all())), prepare(sql) {
        const statement = database.prepare(sql);
        const bind = (...args) => ({
            first:async()=>statement.get(...args),
            all:async()=>({results:statement.all(...args)}),
            run:async()=>statement.run(...args),
        });
        return {...bind(),bind};
    }},
};

const menu = JSON.parse(read("./menu.json"));
const assets = {
    "/hob-logo.jpg":["image/jpeg",readFileSync(new URL("./hob-logo.jpg",import.meta.url))],
    "/":["text/html; charset=utf-8",read("./index.html")],
    "/staff":["text/html; charset=utf-8",read("./staff.html")],
    "/staff-bill.js":["text/javascript; charset=utf-8",read("./staff-bill.js")],
    "/dining-floor.mjs":["text/javascript; charset=utf-8",read("./dining-floor.mjs")],
    "/three.module.min.js":["text/javascript; charset=utf-8",read("./three.module.min.js")],
    "/staff.js":["text/javascript; charset=utf-8",read("./staff.js")],
    "/qr.js":["text/javascript; charset=utf-8",read("./qr.js")],
    "/app.js":["text/javascript; charset=utf-8",read("./app.js")],
    "/style.css":["text/css; charset=utf-8",read("./style.css")],
};
const port = Number(process.env.PORT || 8000);
const host = process.env.TABLEFIRE_HOST || (process.env.RAILWAY_ENVIRONMENT_ID ? "0.0.0.0" : "127.0.0.1");
createServer(async (input,output)=>{
    try {
        const options = {method:input.method,headers:input.headers};
        if (input.method!=="GET" && input.method!=="HEAD") {
            options.body = Readable.toWeb(input);
            options.duplex = "half";
        }
        const origin = publicOrigin || "http://"+(input.headers.host || "localhost");
        const request = new Request(origin+input.url,options);
        const response = await route(request,env,assets,menu);
        output.writeHead(response.status,Object.fromEntries(response.headers));
        output.end(Buffer.from(await response.arrayBuffer()));
    } catch(error) {
        console.error(error.message);
        if (!output.headersSent) output.writeHead(500,{"Content-Type":"application/json"});
        output.end(JSON.stringify({error:"The server could not complete that request."}));
    }
}).listen(port,host,()=>{
    console.log("House Of Bamboo is running at http://localhost:"+port);
    if (host==="0.0.0.0") {
        for (const addresses of Object.values(networkInterfaces())) {
            for (const address of addresses || []) {
                if (address.family==="IPv4" && !address.internal) console.log("Phone on the same Wi-Fi: http://"+address.address+":"+port);
            }
        }
    }
    if (!process.env.TABLEFIRE_STAFF_KEY) console.log("Admin access key: "+env.ADMIN_KEY);
});
