# Priority features

## Better time slider

Right now, we just append a new box every time we get a new data point. But over winter, we get months on end with no updates,
and then in a large fire on a hot day, we get several fire boundary updates every hour.

The long term soution here is a slider which:
 * The user can see clumps of activity when there is quick updates.
 * Can see the absence of information when there are months with no date (e.g. by showing just an empty x axis)
 * Can see date boundaries (at least years, but perhaps months too) and they should not be overbearing.
 * Can zoom into a specific section (e.g. like the timeline on the Chrome network panel, or something similar, or even something else novel if it offers a good ability to narrow down / drill down / etc).

Crucially, now that we have an x axis which has a scale aligned with time, instead of a scale aligned with "how many data points we received new data", we can now implement a proper "Play" button and a "Speed" setting.
 * Before, playing stepped over squares at a consistent rate, but that doesn't tell you how fast fires spread.
 * NOw, we should have "play" move a cursor over the X axis at a consistent rate of time.
 * Speed settings should be toggleable, but all quite faster than realtime (e.g. the slowest should be 1 hour every second).

## Sharing a link to a fire

If there is a fire of interest, then a user should be able to zoom in to a specific location, select a specific time + speed (see "Better time slider" above) and then it will update the URL fragment with this data so that we can share the URL with someone else and it will deep link to the same view.

# North star / stretch goal

Once we have the better time slider and the ability to zoom into a time period and place, then we want to build interactive journalism.

Think of the abc.net.au interactive journalism pages where as the user scrolls down we are able to see stories unfold. 
Here, we want to be able to build tooling to allow journalists to analyse the spread of a fire, take snippets of the fire boundaries,
then incorporate them into an interactive journalist piece. Maybe they have their own photo's to incdlue, maybe they have radio
broadcasts from broadcastify to sync with the fire spreading. Maybe they have flight tracking data to overlay where we can see water bombers taking part in the fire fight. Maybe the tooling lets us manually draw fire breaks at certain times, and place strike teams etc to showcase how the fire fight evolved. Maybe they can incorporate weather observations (wind / humidity / temp / rainfal / fire danger index) and overlay them over the graphic.
