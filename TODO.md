# Priority features

## Better time display

In addition to whatever time we show for the time slider, we should show something a little more prominent as a card in the corner of the map.
Specifically, it should be an analog clock which spins, so you can really get a sense of time.
In an arch over the top of the analog clock, we should also have the sun or moon moving from left (9 on the clock) up to 12 on the clock, then across to 3 on the clock.
After the moon moves from moonrise to moon set, then the sun appears on the left and moves through sunrise, noon, then sunset, before returning to the moon.
May as well lookup an equation to calculate sunrise for each day of the year so we can show a truthful indication of night and day. 
Finally, the card should switch to dark mode when it is night time and light mode when it is day time, with a transition between dusk/dawn. the rest of the app should remain in the same theme so as to not completely bamboozle the user with fast changing theme colours.

## Sharing a link to a fire

If there is a fire of interest, then a user should be able to zoom in to a specific location, select a specific time + speed (see "Better time slider" above) and then it will update the URL fragment with this data so that we can share the URL with someone else and it will deep link to the same view.

# North star / stretch goal

Once we have the better time slider and the ability to zoom into a time period and place, then we want to build interactive journalism.

Think of the abc.net.au interactive journalism pages where as the user scrolls down we are able to see stories unfold. 
Here, we want to be able to build tooling to allow journalists to analyse the spread of a fire, take snippets of the fire boundaries,
then incorporate them into an interactive journalist piece. Maybe they have their own photo's to incdlue, maybe they have radio
broadcasts from broadcastify to sync with the fire spreading. Maybe they have flight tracking data to overlay where we can see water bombers taking part in the fire fight. Maybe the tooling lets us manually draw fire breaks at certain times, and place strike teams etc to showcase how the fire fight evolved. Maybe they can incorporate weather observations (wind / humidity / temp / rainfal / fire danger index) and overlay them over the graphic.
