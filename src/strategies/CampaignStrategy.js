'use strict';
const BaseStrategy = require('./BaseStrategy');
class CampaignStrategy extends BaseStrategy {
  constructor() { super('campaign', ['campaign_boost', 'campaign_underperforming', 'campaign_update']); }
  compose(ctx) {
    const id = ctx.trigger?.payload?.campaign_id;
    const campaign = ctx.merchant.campaigns.find(c => c?.name && (!id || c.id === id));
    if (!campaign) { return null; }
    return this.plan(ctx, `Your campaign “${campaign.name}” has ${Number.isFinite(campaign.clicks) ? campaign.clicks + ' clicks' : 'a new update'}`,
      'Want a quick campaign review?', 'Compare clicks and enquiries over the same dates. Test one headline change before adjusting your budget.',
      'Focus the review on the named campaign.');
  }
}
module.exports = new CampaignStrategy();
