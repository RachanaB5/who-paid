import { respond } from "../lib/handler.js";
export default (req, res) => respond(req, res, req.body);
