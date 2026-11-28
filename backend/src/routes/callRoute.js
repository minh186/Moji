import express from "express";
import { getIceServers } from "../controllers/callController.js";

const router = express.Router();

router.get("/ice-servers", getIceServers);

export default router;
