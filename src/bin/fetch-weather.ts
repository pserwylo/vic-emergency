import { fetchWeather } from '../fetch-weather';
import { importWeather } from '../import-weather';

const run = async () => {
    const feed = await fetchWeather();
    await importWeather(feed);
};

run();
