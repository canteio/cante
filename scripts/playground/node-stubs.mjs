// The playground never fetches client metadata, so these only need to exist.
export class BlockList { addSubnet() {} check() { return true; } }
export const isIP = () => 0;
export const request = () => { throw new Error("playground: no outgoing requests"); };
export const lookup = request;
