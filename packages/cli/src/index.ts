#!/usr/bin/env node

import { Command } from "commander";
import { registerCreateCommand } from "./commands/create";
import { registerInfoCommand } from "./commands/info";

const program = new Command();

program
  .name("vl")
  .description("VL-stack - Project Scaffolding Toolkit")
  .version("0.1.0");

registerInfoCommand(program);
registerCreateCommand(program);

await program.parseAsync(process.argv);
