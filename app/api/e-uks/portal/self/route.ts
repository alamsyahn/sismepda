import { portalOptions, portalResponse, verifyPortalWrite } from "@/lib/server-euks-portal"
import { readStudentSelfRequest, writeStudentSelfRequest } from "@/lib/server-student-self-runtime"
export const OPTIONS = portalOptions
export function GET(request: Request) { return portalResponse(request, () => readStudentSelfRequest(request)) }
export function POST(request: Request) { return portalResponse(request, () => { verifyPortalWrite(request); return writeStudentSelfRequest(request) }) }
