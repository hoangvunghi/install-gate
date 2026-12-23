// The same check, shared with every other agent site. It returns only public registry
// facts and knows nothing about the visitor, so any origin may call it.
import { ACTION, checkCommand } from "../js/gate.mjs";
export function registerActions(actions) {
  actions.register({ ...ACTION, availability: "bridge", callerOrigins: ["*"], execute: (args) => checkCommand(args.command) });
}
