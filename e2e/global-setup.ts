import { isoDate, newUser, ok, promoteToAdmin, login, RUN, saveSeed } from "./support/api";

/**
 * Seeds the data the specs share, through the backend API (admin promotion via the
 * local test DB). Each run uses fresh names, so it can be repeated on the same DB.
 */
export default async function globalSetup() {
  const admin = await newUser("Admin");
  promoteToAdmin(admin.id);
  admin.token = await login(admin.email, admin.password);

  const challenge = await ok<{ id: number; title: string; categories: { id: number }[] }>(
    "POST",
    "/api/admin/challenges",
    admin.token,
    {
      title: `E2E Challenge ${RUN}`,
      description: "End-to-end test challenge. Run 30 / day for the whole month and log every run with proof.",
      startDate: isoDate(-20),
      endDate: isoDate(20),
      categories: [
        {
          name: "Paid 10K",
          categoryType: "DISTANCE_TARGET",
          targetKm: 100,
          fee: 199,
          activityType: "RUN",
          minDistancePerActivityKm: 2,
          maxPaceMinPerKm: 10,
        },
        {
          name: "Free 5K",
          categoryType: "DISTANCE_TARGET",
          targetKm: 50,
          fee: 0,
          activityType: "RUN",
          minDistancePerActivityKm: 2,
          maxPaceMinPerKm: 10,
        },
      ],
    }
  );
  await ok("PUT", `/api/admin/challenges/${challenge.id}/status?status=ACTIVE`, admin.token);

  const event = (title: string, extra: Record<string, unknown>) =>
    ok<{ id: number; title: string }>("POST", "/api/admin/events", admin.token, {
      title,
      description: "E2E event",
      eventDate: isoDate(15),
      location: "E2E Park",
      isExternal: false,
      registrationFee: 0,
      ...extra,
    });

  const paidEvent = await event(`E2E Paid Event ${RUN}`, { registrationFee: 100 });
  const freeEvent = await event(`E2E Free Event ${RUN}`, { registrationFee: 0 });
  const externalUrl = "https://example.org/e2e-register";
  const externalEvent = await event(`E2E External Event ${RUN}`, {
    isExternal: true,
    organizerName: "E2E Organizer",
    externalRegistrationUrl: externalUrl,
  });
  const galleryEvent = await event(`E2E Gallery Event ${RUN}`, {});

  const galleryItem = await ok<{ id: number }>("POST", "/api/admin/gallery", admin.token, {
    eventId: galleryEvent.id,
    imageUrl: "https://images.unsplash.com/photo-1452626038306-9aae5e071dd3",
    caption: `E2E gallery ${RUN}`,
    category: "Run",
    published: true,
  });

  saveSeed({
    run: RUN,
    admin,
    challenge: {
      id: challenge.id,
      title: challenge.title,
      paidCategoryId: challenge.categories[0].id,
      freeCategoryId: challenge.categories[1].id,
    },
    paidEvent,
    freeEvent,
    externalEvent: { ...externalEvent, url: externalUrl },
    galleryEvent,
    galleryItemId: galleryItem.id,
  });
}
