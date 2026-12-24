// Distinct search intent and customer guidance for existing priority landing pages.
// Shared by the interactive page and its initial, crawlable HTML.
export interface SeoPriorityContent {
  title: string;
  description: string;
  overview: string;
  planning: string;
  sectionHeading: string;
  sectionDescription: string;
}

export const SEO_PRIORITY_CONTENT: Record<string, SeoPriorityContent> = {
  '/cab-booking-coimbatore': {
    title: 'Cab Booking in Coimbatore Online | FastPointCab',
    description: 'Book a Coimbatore cab online with FastPointCab. Enter your route, choose a trip type and vehicle, then review the estimated fare before sending your request.',
    overview: 'Plan a Coimbatore cab trip online without guessing which details to share. FastPointCab lets you enter your pickup and destination, choose a ride type and vehicle, and review the trip before sending a request.',
    planning: 'Start with an exact pickup address or landmark and your destination. Add the travel date and a reachable mobile number, then check the vehicle and estimated fare in the trip summary. Toll, parking and other applicable charges may be extra.',
    sectionHeading: 'What to review before you book',
    sectionDescription: 'The booking form shows the route, selected vehicle, departure time and estimated fare together. Check these details before confirming; the final fare depends on actual distance and applicable charges.',
  },
  '/local-taxi-coimbatore': {
    title: 'Local Taxi in Coimbatore for City Rides | FastPointCab',
    description: 'Request a local taxi in Coimbatore for city pickup and drop. Add a clear landmark or address, choose a vehicle and review the trip estimate with FastPointCab.',
    overview: 'For a ride within Coimbatore, enter the actual pickup and drop points rather than just an area name. FastPointCab accepts local ride requests for city journeys, including trips involving places such as Gandhipuram, RS Puram and Peelamedu.',
    planning: 'A building name or nearby landmark helps distinguish busy pickup points. Enter both locations in the booking form, choose a vehicle that suits your group, and review the route and estimated fare before confirming.',
    sectionHeading: 'Choosing a city pickup point',
    sectionDescription: 'Coimbatore streets and neighbourhoods can have similarly named stops. Add an exact address or recognizable landmark at pickup and drop so the trip request is clear; availability is confirmed during booking.',
  },
  '/call-taxi-coimbatore': {
    title: 'Call Taxi Coimbatore: Phone Booking | FastPointCab',
    description: 'Call FastPointCab at +91 94888 34020 for a Coimbatore taxi enquiry, or enter your pickup, destination and travel time in the online booking form.',
    overview: 'Prefer to speak to someone about your taxi request? Call FastPointCab on +91 94888 34020 with your pickup, destination and preferred departure time. You can also submit the same details online.',
    planning: 'When calling, share the exact pickup landmark, destination, travel date, passenger count and vehicle needs. For an online request, use the booking form and review the trip summary before confirming.',
    sectionHeading: 'Information to have ready when you call',
    sectionDescription: 'A precise pickup point and reachable phone number help the team review your request. Ask about availability and any toll, parking or other applicable charges before travel.',
  },
  '/airport-taxi-coimbatore': {
    title: 'Coimbatore Airport Taxi Transfers | FastPointCab',
    description: 'Request a Coimbatore airport taxi pickup or drop with FastPointCab. Add the terminal, flight timing and exact city address, then review your vehicle and trip estimate.',
    overview: 'Plan a pickup or drop at Coimbatore International Airport with a clear meeting point and destination. FastPointCab lets you submit airport transfer details through the existing taxi booking flow.',
    planning: 'For an arrival, include the terminal or meeting point and your flight-related timing. For a departure, enter the full pickup address and airport destination. Check the chosen vehicle, luggage needs and departure time before confirming.',
    sectionHeading: 'Airport pickup and drop details',
    sectionDescription: 'City destinations such as Peelamedu, Gandhipuram and RS Puram need a complete address, not just the neighbourhood name. Add the flight timing and a reachable number so the transfer request can be reviewed.',
  },
  '/outstation-taxi-coimbatore': {
    title: 'Outstation Taxi from Coimbatore | FastPointCab',
    description: 'Plan an outstation taxi from Coimbatore with one-way or round-trip options. Enter the destination, travel date and vehicle, then review your estimate with FastPointCab.',
    overview: 'Travelling beyond Coimbatore? The FastPointCab outstation booking flow accepts a complete destination and lets you choose one-way or round-trip travel before reviewing vehicle options.',
    planning: 'Enter the full destination address rather than only the city name, choose the trip type and travel date, and review the vehicle and estimated fare. Actual distance, tolls, parking and applicable charges affect the final amount.',
    sectionHeading: 'Plan the whole outstation journey',
    sectionDescription: 'For destinations such as Ooty or Munnar, confirm the exact drop point and whether you need a return trip. The route and selected trip type determine the estimate shown in the booking summary.',
  },
  '/coimbatore-to-ooty-taxi': {
    title: 'Coimbatore to Ooty Taxi Booking | FastPointCab',
    description: 'Request a Coimbatore to Ooty taxi with one-way or round-trip options. Enter your exact Ooty drop point, travel date and vehicle to review the estimate.',
    overview: 'For a Coimbatore to Ooty taxi request, specify your pickup in the city and the actual Ooty drop address. The hill destination makes the exact end point more useful than entering Ooty alone.',
    planning: 'Choose one-way or round-trip travel, add the departure date and review the vehicle and estimated fare. Allow for mountain-road conditions when planning your schedule; the final fare follows actual distance and applicable charges.',
    sectionHeading: 'Before leaving for Ooty',
    sectionDescription: 'Include your hotel, bus stand or another recognizable Ooty landmark as the destination. If you plan to return to Coimbatore, select the round-trip option and review the trip summary.',
  },
  '/coimbatore-to-munnar-taxi': {
    title: 'Coimbatore to Munnar Taxi Booking | FastPointCab',
    description: 'Plan a Coimbatore to Munnar taxi request with FastPointCab. Choose one-way or round-trip travel and add the exact Munnar destination, date and vehicle.',
    overview: 'A Coimbatore to Munnar taxi request is easier to review when the destination is a specific stay or landmark, not just the town name. FastPointCab collects the route and travel details in the outstation booking flow.',
    planning: 'Enter your Coimbatore pickup, full Munnar destination and preferred departure date. Choose one-way or round-trip, then review the vehicle and fare estimate; applicable toll, permit, parking or other charges may be additional.',
    sectionHeading: 'Plan your Munnar destination',
    sectionDescription: 'Hotels and meeting points around Munnar can be spread across different localities. Use the full drop address and a reachable phone number so the trip request can be checked accurately.',
  },
  '/taxi-near-me-coimbatore': {
    title: 'Taxi Near Me in Coimbatore | FastPointCab',
    description: 'Need a taxi near your Coimbatore pickup point? Enter a street address or landmark, or use location with permission, then add your destination with FastPointCab.',
    overview: 'Looking for a taxi near your current location in Coimbatore? Enter the pickup address or nearby landmark in the FastPointCab booking form. You can use the location option if you choose to grant access, but it is not required.',
    planning: 'Check that the suggested pickup point matches where you will meet the vehicle, then enter your destination and departure time. Review the trip and vehicle options before submitting your request.',
    sectionHeading: 'Make your nearby pickup easy to find',
    sectionDescription: 'A street, building or recognizable landmark is more useful than “near me” alone. The booking form accepts a typed pickup point even when location permission is unavailable.',
  },
  '/tempo-traveller-rental-coimbatore': {
    title: 'Tempo Traveller Rental Coimbatore | FastPointCab',
    description: 'Enquire about a Tempo Traveller rental in Coimbatore for group travel. Share your group size, luggage needs, pickup, destination and dates for a quote.',
    overview: 'Tempo Traveller rental is intended for group trips that need more seating than a standard cab. FastPointCab lists Traveller options in its vehicle selection; availability and pricing are confirmed for the requested journey.',
    planning: 'Share the number of passengers, luggage requirements, pickup and drop locations, travel date and whether the journey is one-way or round-trip. Contact FastPointCab for a quote rather than relying on a fixed published fare.',
    sectionHeading: 'Details for a Traveller quote',
    sectionDescription: 'The booking vehicle categories include Traveller seating options. Confirm the exact seating configuration and luggage needs when enquiring, because the suitable vehicle depends on your group and trip.',
  },
};
