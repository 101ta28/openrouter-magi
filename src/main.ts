import "dotenv/config";
import React from "react";
import { render } from "ink";
import { App } from "./app";

const args = typeof Bun !== "undefined" ? Bun.argv.slice(2) : process.argv.slice(2);
const question = args.join(" ").trim();

render(React.createElement(App, { question }));
