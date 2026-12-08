import assert from "node:assert/strict"
import test from "node:test"
import { mainNav, isNavGroup } from "../lib/nav"
import { PERMISSION_KEYS } from "../lib/rbac-permissions"
import { effectiveGrants } from "../lib/rbac"
import { sipintarWorkspaceMenu, workspaceTarget } from "../lib/sipintar-workspace"
import { routePolicy } from "../lib/route-policy"

test("system admin sees every actual SISMEPDA UKS module without materialized permission rows", () => {
  const subject = { userId: "fictional-admin", isTeacher: false, roles: [{ id: "fictional-admin", name: "Admin Fiktif", key: "system_admin", permissionKeys: [] }] }
  const grants = effectiveGrants(subject)
  const group = mainNav.find(item => isNavGroup(item) && item.id === "e-uks")
  assert.ok(group && isNavGroup(group))
  assert.deepEqual(sipintarWorkspaceMenu(grants).map(item => item.href), group.children.map(item => item.href))
  assert.ok(sipintarWorkspaceMenu(grants).length >= 9)
  assert.equal(grants.size, PERMISSION_KEYS.length)
})
test("ordinary accounts only see their actual modules and cannot hand off into another module or site", () => {
  const menu = sipintarWorkspaceMenu(new Set(["euks.fitness.read"]))
  assert.deepEqual(menu.map(item => item.href), ["/e-uks/kebugaran"])
  assert.equal(workspaceTarget("/e-uks/kebugaran?classId=fictional", menu), "/e-uks/kebugaran?classId=fictional")
  for (const path of ["https://example.invalid", "//example.invalid/e-uks", "/e-uks/pengaturan", "/e-uks/kebugaran/extra", "/e-uks/kebugaran#x", "/e-uks/kebugaran\\x", "/e-uks/kebugaran\r\nx"]) assert.equal(workspaceTarget(path, menu), null)
  assert.deepEqual(sipintarWorkspaceMenu([]), [])
  assert.equal(routePolicy("/api/e-uks/portal/workspace", "POST"), "public")
  assert.equal(routePolicy("/api/e-uks/portal/workspace", "DELETE"), "public")
  assert.equal(routePolicy("/api/e-uks/portal/workspace", "GET"), "authenticated")
})
