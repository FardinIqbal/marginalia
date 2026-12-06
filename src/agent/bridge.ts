import { agentTools, createAgent } from "@ui-sdk/react/agent"

export const agent = createAgent()
export { agentTools }

export type Agent = typeof agent
