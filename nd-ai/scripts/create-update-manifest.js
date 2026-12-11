const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.resolve(__dirname, "..");
const packageJson = require(path.join(root, "package.json"));
const dist = path.join(root, "dist");
const installerName = "ND-AI-Setup-" + packageJson.version + ".exe";
const installerPath = path.join(dist, installerName);

if (!fs.existsSync(installerPath)) {
  throw new Error("Installer not found: " + installerPath);
}

const installer = fs.readFileSync(installerPath);
const sha512 = crypto.createHash("sha512").update(installer).digest("base64");
const releaseDate = new Date().toISOString();

const yaml = [
  "version: " + packageJson.version,
  "files:",
  "  - url: " + installerName,
  "    sha512: " + sha512,
  "    size: " + installer.length,
  "path: " + installerName,
  "sha512: " + sha512,
  "releaseDate: '" + releaseDate + "'",
  ""
].join("\n");

fs.writeFileSync(path.join(dist, "latest.yml"), yaml, "utf8");
console.log("Created latest.yml for ND AI " + packageJson.version);
