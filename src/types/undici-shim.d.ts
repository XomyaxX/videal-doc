declare module "node:undici" {
  export class ProxyAgent {
    constructor(url: string);
  }
  export function fetch(input: string | URL, init?: RequestInit & { dispatcher?: unknown }): Promise<Response>;
}
