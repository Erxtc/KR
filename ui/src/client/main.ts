import "./main.css";

import { render } from "@solidjs/web";
import { createComponent } from "solid-js";
import { App } from "./App.tsrx";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Root element not found");
}

render(() => createComponent(App, {}), root);