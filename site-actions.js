// The page's own agents call the same check as the form.
import { ACTION, checkCommand } from "./js/gate.mjs";
export function registerActions(actions) {
  actions.register({ ...ACTION, execute: (args) => checkCommand(args.command) });
}
