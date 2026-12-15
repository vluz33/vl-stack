#!/usr/bin/env node

import { Command } from "commander";

const program = new Command();

program
  .name("vl")
  .description("VL Stack - Project Scaffolding Toolkit")
  .version("0.1.0");

program
  .command("info")
  .description("Display VL Stack information")
  .action(() => {
    console.log("");
    console.log("VL Stack v0.1.0");
    console.log("Project Scaffolding Toolkit");
    console.log("");
    console.log("Status: Ready");
    console.log("");
  });

program.parse();
