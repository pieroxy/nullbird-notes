import { ImageTokens } from "../../../ts/components/HistoryView";

const DATA = "data:image/png;base64,AAAA";

describe("ImageTokens", () => {
  test("an image comes back as a chip, the same image as the same token", () => {
    const tokens = new ImageTokens();
    const a = tokens.tokenize("![](" + DATA + ")");
    expect(tokens.tokenize("x ![](" + DATA + ")")).toBe("x " + a);
    expect(tokens.has(a)).toBe(true);
    expect(tokens.render(a)).toHaveLength(3);
  });

  test("a note with the tokens' characters in it is text", () => {
    const tokens = new ImageTokens();
    const text = tokens.tokenize("a 7 b");
    expect(tokens.has(text)).toBe(false);
    expect(text).toBe("a �7� b");
  });
});
