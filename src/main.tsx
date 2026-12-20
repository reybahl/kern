import { render } from "solid-js/web";
import App from "./App";
import { required } from "./lib/assert";

render(() => <App />, required(document.getElementById("root"), "app root"));
