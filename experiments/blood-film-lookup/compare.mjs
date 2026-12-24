// Asks the TypeScript server and the Blood server for the film inventory and compares the answers.
// Both servers read the same environment variables and only send GET requests.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const servers = {
  TypeScript: ["node", [fileURLToPath(new URL("../../dist/mcp-server.js", import.meta.url))]],
  Blood: [fileURLToPath(new URL("./film_lookup", import.meta.url)), []],
};

const messages = (args) => [
  { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "compare", version: "1" } } },
  { method: "notifications/initialized" },
  { id: 2, method: "tools/call", params: { name: "get_film_inventory", arguments: args } },
];

function ask([command, commandArgs], args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { stdio: ["pipe", "pipe", "ignore"] });
    let buffer = "";
    child.on("error", reject);
    child.on("exit", () => reject(new Error(`${command} stopped before it answered`)));
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        const message = JSON.parse(line);
        if (message.id !== 2) continue;
        resolve(message.result);
        child.stdin.end();
      }
    });
    for (const message of messages(args)) {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
    }
  });
}

for (const args of [{ include_availability: false }, { include_availability: true }]) {
  const answers = {};
  for (const [name, server] of Object.entries(servers)) {
    const result = await ask(server, args);
    answers[name] = result.content[0].text;
    if (result.isError) {
      console.log(`${name}: ${answers[name]}`);
      process.exitCode = 1;
    }
  }
  if (process.exitCode) break;
  const same = answers.TypeScript === answers.Blood;
  console.log(`include_availability=${args.include_availability}: ${same ? "same answer" : "DIFFERENT answers"}`);
  if (!same) process.exitCode = 1;
}
process.exit();
