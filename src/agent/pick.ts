import type { BookText } from "../domain/book"
import type { Agent } from "./bridge"
import type { SocraticRunner } from "./runner"
import { createScriptedRunner } from "./scripted"

export async function pickRunner(agent: Agent, text: BookText): Promise<SocraticRunner> {
  const key = import.meta.env.VITE_ANTHROPIC_API_KEY
  if (!key) return createScriptedRunner(agent, text)
  const { anthropicModel, createLiveRunner } = await import("./live")
  return createLiveRunner(agent, anthropicModel(key), text)
}
