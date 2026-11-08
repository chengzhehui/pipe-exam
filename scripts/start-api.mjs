import { apiNodeArgs,assertNode,launchNode,supervise } from './runtime.mjs'

assertNode()
supervise([launchNode(apiNodeArgs())])
