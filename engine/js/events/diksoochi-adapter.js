export class DiksoochiAdapter {
  constructor({ store, profileProvider = null, locationProvider = null }) {
    this.id = 'diksoochi';
    this.store = store;
    this.profileProvider = profileProvider;
    this.locationProvider = locationProvider;
  }

  accepts(event) {
    return /^verse_engaged_(10|30|60)s$/.test(event.event);
  }

  handle(event) {
    const seconds = Number(event.event.match(/(10|30|60)/)?.[1]);
    const profile = this.profileProvider?.();
    if (this.profileProvider && (!profile || profile.pid !== event.profileId)) return;
    const method = this.profileProvider && this.locationProvider ? 'recordStageBEngagement' : 'recordDiksoochiEngagement';
    return this.store[method]({
      ...(profile ? { profileCreatedAt: profile.createdAt, ...this.locationProvider() } : {}),
      pid: event.profileId,
      experience: event.context.experience,
      sid: event.context.sid,
      chapter: event.context.chapter,
      seconds,
      occurredAt: event.occurredAt
    });
  }
}
