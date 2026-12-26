import { describe, expect, it } from "vitest";
import {
  createFrameReader,
  encodeFrame,
  type IpcOperation,
  MAX_FRAME_BYTES,
  parseResponse,
  requestSchema,
} from "#/ipc";
import vectors from "../vectors/ipc-v1.json" with { type: "json" };

const fromHex = (hex: string) => Uint8Array.from(Buffer.from(hex, "hex"));

describe("messages", () => {
  it.each(vectors.validRequests)("accepts the request $name", ({ message }) => {
    expect(requestSchema.parse(message)).toEqual(message);
  });
  it.each(vectors.invalidRequests)("refuses the request with $name", ({ message }) => {
    expect(requestSchema.safeParse(message).success).toBe(false);
  });
  it.each(vectors.validResponses)("accepts the response $name", ({ message }) => {
    expect(parseResponse(message.op as IpcOperation, message)).toEqual(message);
  });
  it.each(vectors.invalidResponses)("refuses the response with $name", ({ message }) => {
    expect(parseResponse(message.op as IpcOperation, message)).toBeUndefined();
  });
  it("refuses an answer to another operation", () => {
    const [first] = vectors.validResponses;
    expect(first?.message.op).toBe("hello");
    expect(parseResponse("get_wallet", first?.message)).toBeUndefined();
  });
});

describe("frames", () => {
  it.each(vectors.frames)("writes and reads $name", ({ json, hex }) => {
    expect(Buffer.from(encodeFrame(json)).toString("hex")).toBe(hex);
    expect(createFrameReader()(fromHex(hex))).toEqual([json]);
  });
  it.each(vectors.invalidFrames)("refuses a frame that is $name", ({ hex }) => {
    expect(() => createFrameReader()(fromHex(hex))).toThrow("The IPC frame");
  });
  it("puts pieces together and splits joined frames", () => {
    const bytes = [encodeFrame({ a: 1 }), encodeFrame({ b: 2 })].flatMap((frame) => [...frame]);
    const read = createFrameReader();
    expect(bytes.flatMap((byte) => read(Uint8Array.of(byte)))).toEqual([{ a: 1 }, { b: 2 }]);
    expect(createFrameReader()(Uint8Array.from(bytes))).toEqual([{ a: 1 }, { b: 2 }]);
  });
  it("does not send more than the other side accepts", () => {
    expect(encodeFrame("a".repeat(MAX_FRAME_BYTES - 2))).toHaveLength(MAX_FRAME_BYTES + 4);
    expect(() => encodeFrame("a".repeat(MAX_FRAME_BYTES - 1))).toThrow("too large");
  });
});
