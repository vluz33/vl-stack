import type { Command } from "commander";

export function registerInfoCommand(program: Command): void {
  program
    .command("info")
    .description("Exibe informações sobre o VL-stack")
    .action(() => {
      console.log("");
      console.log("VL-stack v0.1.0");
      console.log("Project Scaffolding Toolkit");
      console.log("");
      console.log("Comandos disponíveis:");
      console.log("  vl info");
      console.log("  vl create <nome>");
      console.log("");
    });
}
