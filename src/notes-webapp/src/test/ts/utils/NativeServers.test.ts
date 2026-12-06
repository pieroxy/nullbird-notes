import { parseServers } from "../../../ts/utils/NativeServers";

describe("NativeServers", () => {
  test("the app's list, as shown", () => {
    expect(parseServers([
      { url: "https://notes.example.com", accounts: ["alice", "bob"], current: true },
      { url: "https://other.example.com:8443", accounts: [], current: false },
    ])).toEqual([
      { url: "https://notes.example.com", name: "notes.example.com", accounts: ["alice", "bob"], current: true },
      { url: "https://other.example.com:8443", name: "other.example.com:8443", accounts: [], current: false },
    ]);
  });

  test("anything that isn't a server is left out", () => {
    expect(parseServers(undefined)).toEqual([]);
    expect(parseServers({ url: "https://a.b" })).toEqual([]);
    expect(parseServers([null, "https://a.b", { url: "http://a.b" }, { url: "https://a.b/x" }, { accounts: [] }])).toEqual([]);
    expect(parseServers([{ url: "https://a.b", accounts: ["alice", 3], current: "yes" }]))
      .toEqual([{ url: "https://a.b", name: "a.b", accounts: ["alice"], current: false }]);
  });
});
