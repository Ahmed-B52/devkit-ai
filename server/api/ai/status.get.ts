import { defineEventHandler } from "h3";
import { providers } from "../../../shared/ai/complete";

export default defineEventHandler(() => ({
  serverKey: Boolean(process.env.DEVKIT_PROVIDER_KEY && process.env.DEVKIT_PROVIDER_KEY.length >= 8),
  providers: providers.map((provider) => ({ id: provider.id, label: provider.label, model: provider.model })),
}));
