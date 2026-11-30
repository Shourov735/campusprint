declare module "json-server" {
  import type { Express, RequestHandler, Router } from "express";

  interface DefaultsOptions {
    logger?: boolean;
    static?: string;
    noCors?: boolean;
    noGzip?: boolean;
    readOnly?: boolean;
    bodyParser?: boolean;
  }

  const jsonServer: {
    create: () => Express;
    router: (source: string | Record<string, unknown>) => Router;
    defaults: (options?: DefaultsOptions) => RequestHandler[];
  };

  export default jsonServer;
}
