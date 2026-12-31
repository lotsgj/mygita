export class ResumeAdapter {
  constructor({ store, profileProvider = null, locationProvider = null }) {
    this.id = 'resume';
    this.store = store;
    this.profileProvider = profileProvider;
    this.locationProvider = locationProvider;
  }

  accepts(event) {
    return event.event === 'location_changed' || event.event === 'home_opened';
  }

  handle(event) {
    const base = {
      pid: event.profileId,
      language: String(event.context.language || 'en'),
      savedAt: event.occurredAt
    };
    if (this.profileProvider && this.locationProvider) {
      const profile = this.profileProvider();
      const location = this.locationProvider();
      if (!profile || profile.pid !== event.profileId) return;
      return this.store.saveStageBResume({ ...base, ...location, profileCreatedAt: profile.createdAt, view: event.event === 'home_opened' ? 'home' : 'experience', experience: event.context.experience, sid: event.context.sid });
    }
    if (event.context.product) base.product = event.context.product;
    if (event.event === 'home_opened') {
      return this.store.saveResume({ ...base, view: 'home' });
    }
    return this.store.saveResume({
      ...base,
      view: 'experience',
      experience: event.context.experience,
      sid: event.context.sid
    });
  }
}
