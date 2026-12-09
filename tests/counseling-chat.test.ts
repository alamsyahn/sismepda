import { strict as assert } from "node:assert"
import { test } from "node:test"
import {
  anonymousLabel,
  chatCommand,
  counselingRights,
} from "../lib/counseling-chat"
import type { AuthorizationContext } from "../lib/rbac-access"
const rights = (roles: { key: string; permissionKeys: string[] }[]) =>
  counselingRights({
    roles: roles.map((role) => ({ ...role, id: role.key, name: role.key })),
  } as Pick<AuthorizationContext, "roles">)
test("counseling denies guardians and generic admins; history needs explicit counselor-role grant", () => {
  assert.deepEqual(
    rights([
      {
        key: "system_admin",
        permissionKeys: ["euks.counseling.manage", "euks.counseling.history"],
      },
    ]),
    { guardian: false, counselor: false, history: false },
  )
  assert.equal(
    rights([
      { key: "tim_konseling", permissionKeys: ["euks.counseling.manage"] },
    ]).history,
    false,
  )
  assert.equal(
    rights([
      {
        key: "tim_konseling",
        permissionKeys: ["euks.counseling.manage", "euks.counseling.history"],
      },
    ]).history,
    true,
  )
  assert.equal(
    rights([
      { key: "tim_konseling", permissionKeys: ["euks.counseling.manage"] },
      { key: "history_review", permissionKeys: ["euks.counseling.history"] },
    ]).history,
    true,
  )
  assert.deepEqual(
    rights([
      { key: "wali_murid", permissionKeys: [] },
      {
        key: "tim_konseling",
        permissionKeys: ["euks.counseling.manage", "euks.counseling.history"],
      },
    ]),
    { guardian: true, counselor: false, history: false },
  )
})
test("conversation mode cannot be changed by send/edit/read commands or foreign identity inputs", () => {
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
  assert.equal(
    chatCommand.safeParse({
      action: "send",
      conversationId: id,
      requestId: id,
      body: "Uji",
      anonymous: false,
    }).success,
    false,
  )
  assert.equal(
    chatCommand.safeParse({
      action: "start",
      anonymous: true,
      requestId: id,
      ownerId: "other",
    }).success,
    false,
  )
  assert.equal(
    chatCommand.safeParse({
      action: "hide",
      conversationId: id,
      messageId: "message",
      undo: true,
    }).success,
    false,
  )
  assert.equal(
    chatCommand.safeParse({
      action: "edit",
      conversationId: id,
      messageId: "message",
      requestId: id,
      version: 0,
      body: "Uji",
    }).success,
    false,
  )
  assert.equal(anonymousLabel(id), anonymousLabel(id))
  assert.ok(!anonymousLabel(id).includes("owner"))
})
