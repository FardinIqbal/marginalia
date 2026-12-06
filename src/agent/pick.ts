import type { Agent } from "./bridge"
import type { SocraticRunner } from "./runner"
import { createScriptedRunner } from "./scripted"

export async function pickRunner(agent: Agent): Promise<SocraticRunner> {
  const key = import.meta.env.VITE_ANTHROPIC_API_KEY
  if (!key) return createScriptedRunner(agent)
  const { anthropicModel, createLiveRunner } = await import("./live")
  return createLiveRunner(agent, anthropicModel(key))
}
