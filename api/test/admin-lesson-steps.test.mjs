/**
 * Interactive lesson steps (stepsJson) through the admin routes.
 * 1. A lesson created with stepsJson stores it, and it reads back unchanged (create inside a new course, and add to an
 *    existing course).
 * 2. Current behaviour, recorded and not changed: an update that sends translations without stepsJson clears the steps;
 *    an update with no translations leaves them alone.
 */
import { test } from "vitest";
import assert from "node:assert";
import { apiFetch, startApi, login, prerequisitesMissing } from "./_harness.mjs";

const STEPS = JSON.stringify([
  { kind: "choice", question: "2+2?", options: ["3", "4"], answer: 1 },
]);

test("admin lesson steps: stored on create, kept on a title-less edit, cleared by an edit with translations", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9970, tag: "lesson-steps" });
  const { BASE, prisma } = api;
  const call = async (method, path, H, body) => {
    const res = await apiFetch("call", `${BASE}${path}`, {
      method,
      headers: { ...H, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: (await res.json().catch(() => null))?.data };
  };
  const steps = (lessonId) =>
    prisma.lessonTranslation
      .findFirst({ where: { lessonId, lang: "uz" } })
      .then((t) => t?.stepsJson);
  try {
    const person = (id) => ({ id, first_name: "L", language_code: "uz" });
    await login(BASE, person(999470001));
    await prisma.user.update({ where: { telegramId: "999470001" }, data: { role: "admin" } });
    const { H: admin } = await login(BASE, person(999470001));

    // 1. created inside a new course, with steps
    const course = await call("POST", "/admin/courses", admin, {
      category: "algebra",
      translations: [{ lang: "uz", title: "K" }],
      lessons: [{ translations: [{ lang: "uz", title: "L1", body: "b", stepsJson: STEPS }] }],
    });
    assert.equal(course.status, 201);
    const lessonA = await prisma.lesson.findFirst({ where: { courseId: course.data.id } });
    assert.equal(await steps(lessonA.id), STEPS, "steps stored on create inside a course");

    // 2. added to an existing course, with steps
    const added = await call("POST", `/admin/courses/${course.data.id}/lessons`, admin, {
      translations: [{ lang: "uz", title: "L2", body: "b2", stepsJson: STEPS }],
    });
    assert.equal(added.status, 201);
    assert.equal(await steps(added.data.id), STEPS, "steps stored when added to a course");

    // 3. edit with no translations: steps untouched
    await call("PATCH", `/admin/lessons/${added.data.id}`, admin, { order: 4 });
    assert.equal(await steps(added.data.id), STEPS, "an edit without translations keeps the steps");

    // 4. edit that sends a title/body without stepsJson: steps are cleared (current behaviour, not changed)
    const edited = await call("PATCH", `/admin/lessons/${added.data.id}`, admin, {
      translations: [{ lang: "uz", title: "L2 yangi", body: "b3" }],
    });
    assert.equal(edited.status, 200);
    assert.equal(
      await steps(added.data.id),
      null,
      "an edit with translations and no stepsJson clears the steps",
    );
  } finally {
    await api.stop();
  }
});
