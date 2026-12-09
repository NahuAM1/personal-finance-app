import type { Change } from "./finance-ports";

// What the tools of one turn did, for the person to see and undo: every record that they
// created or changed, in order, and what the app must open for them.

/** What the browser does for the person, after the turn. */
export type ClientAction = "open_receipt_scanner";

export class ChangeLog {
  private readonly written: Change[] = [];
  private readonly asked: ClientAction[] = [];

  record(change: Change): void {
    this.written.push(change);
  }

  ask(action: ClientAction): void {
    if (!this.asked.includes(action)) this.asked.push(action);
  }

  changes(): Change[] {
    return [...this.written];
  }

  actions(): ClientAction[] {
    return [...this.asked];
  }
}
