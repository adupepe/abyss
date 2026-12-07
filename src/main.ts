import "./styles.css";
import { mountAbyss } from "./abyss/mount";

const host = document.querySelector<HTMLElement>("#app");
if (host) mountAbyss(host);
