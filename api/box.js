import { respondBox } from "../lib/handler.js";
export default (req, res) => respondBox(req, res, req.body);
