import { copyFile, mkdir } from "node:fs/promises";

const publicFiles = [
    "index.html", "staff.html", "style.css", "app.js", "staff.js",
    "staff-bill.js", "qr.js", "QR-LICENSE.txt", "dining-floor.mjs",
    "three.module.min.js", "THREE-LICENSE.txt", "hob-logo.jpg"
];
const output = new URL("./dist/frontend/", import.meta.url);
await mkdir(output, { recursive: true });
await Promise.all(publicFiles.map(name =>
    copyFile(new URL("./web/" + name, import.meta.url), new URL(name, output))
));
