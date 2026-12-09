/**
 * L2-4 in-process tests (materials): access rule over the source, and the service over a fake port.
 * In-process, so coverage measures them.
 */
import { expect, test } from "vitest";
import { canAccessMaterial } from "../src/materials/domain/access.ts";
import { MaterialsService } from "../src/materials/application/materials.service.ts";

const item = (over = {}) => ({ tier: "free", isPremium: false, isDemo: false, ...over });

test("materials access: admin sees everything; demo and free are open; the rest needs premium", () => {
  expect(
    canAccessMaterial(item({ tier: "pro", isPremium: true }), { isPremium: false, role: "admin" }),
  ).toBe(true);
  expect(
    canAccessMaterial(item({ isDemo: true, tier: "pro" }), { isPremium: false, role: "user" }),
  ).toBe(true);
  expect(canAccessMaterial(item(), { isPremium: false, role: "user" })).toBe(true);
  expect(canAccessMaterial(item({ tier: "standart" }), { isPremium: false, role: "user" })).toBe(
    false,
  );
  expect(canAccessMaterial(item({ tier: "standart" }), { isPremium: true, role: "user" })).toBe(
    true,
  );
  expect(canAccessMaterial(item({ isPremium: true }), { isPremium: false, role: "user" })).toBe(
    false,
  );
});

function fakeRepo(over = {}) {
  return {
    findUser: async () =>
      over.user ?? { id: "u1", isPremium: false, role: "user", telegramId: "1" },
    listActiveModules: async () => over.modules ?? [],
    findModuleForUser: async () => over.module ?? null,
    findTopicForUser: async () => null,
    findFileForUser: async () => null,
  };
}
const files = {
  signedUrl: () => "url",
  verifyToken: () => true,
  getStream: async () => null,
  size: async () => 0,
  newKey: () => "k",
  put: async () => undefined,
  delete: async () => undefined,
};
const channel = { isChannelMember: async () => false };

test("materials service: list maps each module with its counts and the access flag for the user", async () => {
  const modules = [
    {
      id: "m1",
      category: "algebra",
      tier: "standart",
      isPremium: true,
      isDemo: false,
      translations: [{ lang: "uz", name: "Modul", description: "T" }],
      topics: [{ _count: { files: 2 } }, { _count: { files: 1 } }],
    },
  ];
  const rows = await new MaterialsService(fakeRepo({ modules }), files, channel).list("u1", "uz");
  expect(rows).toEqual([
    {
      id: "m1",
      name: "Modul",
      description: "T",
      category: "algebra",
      tier: "standart",
      isPremium: true,
      isDemo: false,
      topicsCount: 2,
      filesCount: 3,
      hasAccess: false,
    },
  ]);
});

test("materials service: getModule returns 404 when the module is not visible", async () => {
  const svc = new MaterialsService(fakeRepo(), files, channel);
  await expect(svc.getModule("u1", "nope", "uz")).rejects.toMatchObject({ status: 404 });
});
