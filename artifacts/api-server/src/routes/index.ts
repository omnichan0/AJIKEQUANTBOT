import { Router, type IRouter } from "express";
import healthRouter    from "./health";
import miniappRouter   from "./miniapp";
import whatsappRouter  from "./whatsapp";
import tickerRouter    from "./ticker";
import newsRouter      from "./news";
import referralRouter  from "./referral";
import adminRouter     from "./adminRoutes";
import externalRouter  from "./external";
import devRouter       from "./devRoutes";

const router: IRouter = Router();

router.use(healthRouter);
router.use(miniappRouter);
router.use("/api/whatsapp",  whatsappRouter);   // POST /api/whatsapp/webhook
router.use(tickerRouter);                       // GET  /api/ticker
router.use(newsRouter);                         // GET  /api/miniapp/news
router.use(referralRouter);                     // GET  /api/miniapp/referral-stats
router.use(adminRouter);
router.use(externalRouter);                     // External API
router.use(devRouter);                          // AJIKE Build — Developer API

export default router;
