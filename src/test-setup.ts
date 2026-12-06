import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"

Object.assign(globalThis, { __UI_SDK_STRICT__: true })
afterEach(cleanup)
