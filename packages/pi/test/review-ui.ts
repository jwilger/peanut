import { styleText, type TextAttributes } from "@earendil-works/pi-tui";

export const reviewTheme = {
  style: (text: string, attributes: TextAttributes) =>
    styleText(text, attributes, "truecolor"),
};

// Drive the same review component as the terminal, not the write function.
export function reviewUI(
  record: (title: string, text: string) => Promise<boolean>,
) {
  return async (create: Function) => {
    let outcome;
    const view = create(
      { terminal: { rows: 5000, columns: 500 }, requestRender() {} },
      reviewTheme,
      {},
      (value: unknown) => {
        outcome = value;
      },
    );
    const frame: string[] = view.render(500);
    const yes = await record(frame[0], frame.slice(1, -2).join("\n"));
    view.handleInput("r");
    view.render(500);
    view.handleInput(yes ? "y" : "\r");
    return outcome;
  };
}
