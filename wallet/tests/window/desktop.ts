/** The accessibility interface of this system: the test sees and presses only what a person with a screen reader can. */
export type Desktop = {
  /** All text a person can read or press in the windows of the app, one line per element. */
  texts(pid: number): Promise<string>;
  /** Presses the button or tab with this exact accessible name. Throws when there is none. */
  press(pid: number, name: string): Promise<void>;
  /** Saves a PNG of the whole screen. */
  screenshot(file: string): Promise<void>;
};

async function open(): Promise<Desktop> {
  if (process.platform === "linux") return (await import("./linux")).linux;
  if (process.platform === "darwin") return (await import("./macos")).macos;
  if (process.platform === "win32") return (await import("./windows")).windows;
  throw new Error(`There is no window test for ${process.platform}`);
}
export const desktop = await open();
