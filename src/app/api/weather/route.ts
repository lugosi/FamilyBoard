import { NextResponse } from "next/server";
import { withRouteObs } from "@/lib/obs";
import { fetchOpenMeteo, getWeatherCoordinates } from "@/lib/weather";

export async function GET() {
  return withRouteObs("weather", async () => {
    if (!getWeatherCoordinates()) {
      return NextResponse.json(
        { error: "Set WEATHER_LAT and WEATHER_LON" },
        { status: 501 },
      );
    }
    try {
      const snapshot = await fetchOpenMeteo();
      if (!snapshot) {
        return NextResponse.json({ error: "Weather unavailable" }, { status: 502 });
      }
      return NextResponse.json(snapshot);
    } catch (e) {
      // Upstream Open-Meteo / network failures — not an app bug.
      const message = e instanceof Error ? e.message : "weather_error";
      return NextResponse.json({ error: message }, { status: 502 });
    }
  });
}
