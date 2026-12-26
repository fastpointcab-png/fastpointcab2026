import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, memo } from 'react';
import { BookingDetails, VehicleType, TripType, FareBreakdown, PlaceData } from '../types';
import { MapPin, User, Phone, Smartphone, Car, Calendar, Clock, ArrowRight, ArrowLeft, CheckCircle2, MessageCircle, Map as MapIcon, AlertTriangle, Repeat, Navigation, X, ChevronUp, ChevronDown, Locate, Plus, Minus } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { sendBookingEmail } from '../services/emailService';
import { trackSuccessfulBookingConversion } from '../services/googleAdsConversion';
import { ensureDeviceAccess } from './DeviceAccessGate';
import { LanguageSwitch, localizedAlert, useLanguage } from '../i18n';
import { formatTime12Hour } from '../utils/time';

const OutstationSelectionIndicator = React.lazy(() => import('./OutstationSelectionIndicator').then((module) => ({ default: module.OutstationSelectionIndicator })));
declare const google: any;

const getGeolocationErrorMessage = (error: GeolocationPositionError | any) => {
  switch (error?.code) {
    case 1:
      return 'Location access is blocked. In Chrome, open the site permissions, set Location to Allow, then try again.';
    case 2:
      return 'Location is unavailable. Turn on Android Location/GPS and try again.';
    case 3:
      return 'Location request timed out. Check your GPS signal and try again.';
    default:
      return 'Unable to get your location. Check browser and device location settings, then try again.';
  }
};

const TripTypeRental = (TripType as any).RENTAL || 'Rental' as TripType;
const LEAD_ID_KEY = 'fastpointcab-active-lead-id';
const newLeadId = () => `lead_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
const savedLeadId = () => {
  try {
    const existing = sessionStorage.getItem(LEAD_ID_KEY);
    if (existing && /^lead_\d+_[a-z0-9]+$/.test(existing)) return existing;
    const id = newLeadId();
    sessionStorage.setItem(LEAD_ID_KEY, id);
    return id;
  } catch { return newLeadId(); }
};

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
let mapsLoadPromise: Promise<void> | null = null;

const loadGoogleMapsScript = (): Promise<void> => {
  if ((window as any).google?.maps) return Promise.resolve();
  if (mapsLoadPromise) return mapsLoadPromise;

  mapsLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src*="maps.googleapis.com/maps/api/js"]');
    const script = existing || document.createElement('script');
    const timeout = window.setTimeout(() => fail(new Error('Google Maps timed out')), 15000);

    const cleanup = () => {
      window.clearTimeout(timeout);
      script.removeEventListener('load', loaded);
      script.removeEventListener('error', failed);
    };
    const fail = (error: Error) => {
      cleanup();
      script.remove();
      mapsLoadPromise = null;
      reject(error);
    };
    const loaded = () => {
      if (!(window as any).google?.maps) return fail(new Error('Google Maps unavailable'));
      cleanup();
      resolve();
    };
    const failed = () => fail(new Error('Google Maps failed to load'));

    script.addEventListener('load', loaded, { once: true });
    script.addEventListener('error', failed, { once: true });
    if (!existing) {
      script.src = `https://maps.googleapis.com/maps/api/js?key=${API_KEY}&libraries=places`;
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return mapsLoadPromise;
};
const IST_TIME_ZONE = 'Asia/Kolkata';
const PICKUP_MAP_PIN_URL = '/images/map-pin-green.svg';
const DROP_MAP_PIN_URL = '/images/map-pin-red.svg';

const createMapPinIcon = (url: string) => ({
  url,
  scaledSize: new google.maps.Size(28, 48),
  anchor: new google.maps.Point(14, 48),
});

type IstDateTime = { date: string; time: string };

const getIntlPart = (parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) =>
  parts.find(part => part.type === type)?.value || '';

const formatIstDateTime = (timestamp: number): IstDateTime => {
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(timestamp));

  return {
    date: `${getIntlPart(parts, 'year')}-${getIntlPart(parts, 'month')}-${getIntlPart(parts, 'day')}`,
    time: `${getIntlPart(parts, 'hour')}:${getIntlPart(parts, 'minute')}`,
  };
};

const IST_TIME_OPTIONS = Array.from({ length: 24 * 60 }, (_, minuteOfDay) => {
  const hours = Math.floor(minuteOfDay / 60);
  const minutes = minuteOfDay % 60;
  const value = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return { value, label: formatTime12Hour(value) };
});


const ONE_WAY_PRICING: Record<VehicleType, number> = {
  [VehicleType.MINI]: 23,
  [VehicleType.SEDAN]: 25,
  [VehicleType.SUV]: 35,
  [VehicleType.SUV_PLUS]: 35,
  [VehicleType.INNOVA]: 40,
  [VehicleType.LUXURY]: 0,
  [VehicleType.TEMPO_TRAVELLER]: 0,
  [VehicleType.TOURIST_BUS]: 0,
  [VehicleType.CUSTOM]: 0,
};

const ROUND_TRIP_PRICING: Record<VehicleType, number> = {
  [VehicleType.MINI]: 14,
  [VehicleType.SEDAN]: 15,
  [VehicleType.SUV]: 19.5,
  [VehicleType.SUV_PLUS]: 22,
  [VehicleType.INNOVA]: 22.5,
  [VehicleType.LUXURY]: 0,
  [VehicleType.TEMPO_TRAVELLER]: 0,
  [VehicleType.TOURIST_BUS]: 0,
  [VehicleType.CUSTOM]: 0,
};

const LOCAL_PRICING: Record<VehicleType, number> = {
  [VehicleType.MINI]: 23,
  [VehicleType.SEDAN]: 25,
  [VehicleType.SUV]: 40,
  [VehicleType.SUV_PLUS]: 45,
  [VehicleType.INNOVA]: 50,
  [VehicleType.LUXURY]: 0,
  [VehicleType.TEMPO_TRAVELLER]: 0,
  [VehicleType.TOURIST_BUS]: 0,
  [VehicleType.CUSTOM]: 0,
};

const ONE_WAY_SHORT_RATES: Record<string, number> = {
  [VehicleType.MINI]: 23,
  [VehicleType.SEDAN]: 25,
  [VehicleType.SUV]: 40,
  [VehicleType.SUV_PLUS]: 45,
  [VehicleType.INNOVA]: 50,
};

const OUTSTATION_ONE_WAY_LONG_RATES: Record<string, number> = {
  [VehicleType.MINI]: 14,
  [VehicleType.SEDAN]: 15,
  [VehicleType.SUV]: 18,
  [VehicleType.SUV_PLUS]: 18,
  [VehicleType.INNOVA]: 20,
};

const OUTSTATION_ONE_WAY_LONG_BASE_FARES: Record<string, number> = {
  [VehicleType.MINI]: 400,
  [VehicleType.SEDAN]: 400,
  [VehicleType.SUV]: 600,
  [VehicleType.SUV_PLUS]: 600,
  [VehicleType.INNOVA]: 700,
};

const LOCAL_SHORT_RATES: Record<string, number> = {
  [VehicleType.MINI]: 23,
  [VehicleType.SEDAN]: 25,
  [VehicleType.SUV]: 40,
  [VehicleType.SUV_PLUS]: 45,
  [VehicleType.INNOVA]: 50,
};

const HILL_STATIONS = [
  'ooty', 'udhaga', 'kodai', 'munnar', 'yercaud', 'coorg', 'kodagu', 
  'wayanad', 'valparai', 'yelagiri', 'kolli', 'velliangiri', 'topslip',
  'vagamon', 'thekkady', 'idukki', 'pykara', 'masinagudi', 'coonoor', 
  'palamathi', 'javadi', 'megamalai', 'nilgiri', 'dindigul', 'madikeri',
  'kodagiri', 'kotagiri', 'kothagiri', 'gudalur', 'mudumalai', 'bandipur',
  'chikmagalur', 'sakleshpur', 'agumbe', 'kudremukh', 'sringeri', 'horanadu',
  'vythiri', 'lakkidi', 'peermade', 'kumily', 'ponmudi', 'muthanga',
  'meppadi', 'thusharagiri', 'vattavada', 'marayoor', 'nelliyampathy',
  'parambikulam', 'athirapally', 'theni', 'bodinayakkanur', 'cumbum', 
  'shringeri', 'kalpetta', 'bathery', 'mananthavady'
];

// Major Hill Station Zones (Lat, Lng, Radius in KM)
const HILL_STATION_ZONES = [
  { name: 'Ooty/Nilgiris', lat: 11.4102, lng: 76.6950, radius: 40 },
  { name: 'Kodaikanal', lat: 10.2381, lng: 77.4891, radius: 30 },
  { name: 'Munnar', lat: 10.0889, lng: 77.0595, radius: 35 },
  { name: 'Yercaud', lat: 11.7753, lng: 78.2093, radius: 15 },
  { name: 'Coorg/Madikeri', lat: 12.4244, lng: 75.7382, radius: 40 },
  { name: 'Wayanad', lat: 11.6854, lng: 76.1320, radius: 40 },
  { name: 'Valparai', lat: 10.3271, lng: 76.9554, radius: 25 },
  { name: 'Yelagiri', lat: 12.5785, lng: 78.6385, radius: 15 },
  { name: 'Kolli Hills', lat: 11.2721, lng: 78.3396, radius: 20 },
  { name: 'Thekkady', lat: 9.6031, lng: 77.1615, radius: 25 },
  { name: 'Chikmagalur', lat: 13.3161, lng: 75.7720, radius: 30 },
];

const HILL_EXCLUSION_KEYWORDS = [
  // Base towns near Nilgiris (MOST IMPORTANT)
  'mettupalayam',
  'karamadai',
  'coimbatore',
  'sirumugai',
  'annur',
  'periyanaickenpalayam',
  'sathyamangalam',

  // Entry/low altitude routes
  'gobichettipalayam',
  'tiruppur',
  'pollachi',
  'udumalaipettai',
  'dharapuram',

  // Kerala plains (avoid false hill triggers)
  'palakkad',
  'thrissur',
  'ernakulam',
  'cochin',
  'alappuzha',

  // Border buffer towns
  'bhavani',
  'salem city',
  'erode city'
];

const calculateHaversineDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

const checkIsHillStation = async (address: string, coords?: { lat: number; lng: number }): Promise<boolean> => {
  if (!address && !coords) return false;

  const lower = address ? address.toLowerCase() : '';

  // ❌ 1. EXCLUSION CHECK FIRST (VERY IMPORTANT)
  if (lower && HILL_EXCLUSION_KEYWORDS.some(word => lower.includes(word))) {
    return false;
  }

  // ✅ 2. FAST KEYWORD CHECK
  if (lower && HILL_STATIONS.some(hs => lower.includes(hs))) {
    return true;
  }

  // 3. COORDINATES CHECK (ACCURATE)
  try {
    let lat = coords?.lat;
    let lng = coords?.lng;

    if (typeof lat !== 'number' || typeof lng !== 'number') {
      if (!(window as any).google?.maps?.Geocoder) return false;

      const geocoder = new (window as any).google.maps.Geocoder();

      const result = await new Promise<any[]>((resolve, reject) => {
        geocoder.geocode({ address }, (results: any, status: string) => {
          if (status === 'OK' && results) resolve(results);
          else reject(status);
        });
      });

      if (result && result[0]) {
        const loc = result[0].geometry.location;
        lat = loc.lat();
        lng = loc.lng();
      }
    }

    if (typeof lat === 'number' && typeof lng === 'number') {
      return HILL_STATION_ZONES.some(zone => {
        const dist = calculateHaversineDistance(lat!, lng!, zone.lat, zone.lng);
        return dist <= zone.radius;
      });
    }
  } catch (e) {
    console.error('Hill station detection geocode/coords check failed:', e);
  }

  return false;
};

const NO_FARE_VEHICLES = [
  VehicleType.LUXURY,
  VehicleType.TEMPO_TRAVELLER,
  VehicleType.TOURIST_BUS,
  VehicleType.CUSTOM
];

interface FareDetails {
  total: number;
  breakdown: {
    distanceFare: number;
    driverBeta: number;
    extraDaysFare: number;
    waitingCharge: number;
    hillCharge: number;
    baseFare: number;
    ratePerKm?: number;
    billableDistance?: number;
    extraCharges?: number;
  };
  displayTotal: string;
}

const formatFare = (amount: number): string => `\u20B9${amount.toLocaleString('en-IN')}`;

const calculateFareDetails = (distance: number, vehicle: VehicleType, tripType: TripType = TripType.ONE_WAY, localPackage?: string, days: number = 1, waitingHours: number = 0, isHillStation: boolean = false): FareDetails => {
  const result: FareDetails = {
    total: 0,
    breakdown: { distanceFare: 0, driverBeta: 0, extraDaysFare: 0, waitingCharge: 0, hillCharge: 0, baseFare: 0, ratePerKm: 0, billableDistance: 0, extraCharges: 0 },
    displayTotal: 'Call for Quote'
  };

  if (NO_FARE_VEHICLES.includes(vehicle)) return result;
  
  let pricingList = ONE_WAY_PRICING;
  if (tripType === TripType.ROUND_TRIP) {
    pricingList = ROUND_TRIP_PRICING;
  } else if (tripType === TripType.LOCAL) {
    pricingList = LOCAL_PRICING;
  }
  const perKmRate = pricingList[vehicle] || 0;

  let hillCharge = 0;
  result.breakdown.hillCharge = hillCharge;

  if (tripType === TripTypeRental) {
    const pkg = LOCAL_PACKAGES.find(p => p.id === localPackage);
    if (!pkg) return result;
    
    // Parse hours from id (e.g. '4hr40km' -> 4)
    const matches = pkg.id.match(/^(\d+)hr/);
    const hours = matches ? parseInt(matches[1]) : 0;
    
    let hourlyRate = 0;
    if (vehicle === VehicleType.MINI) {
      hourlyRate = 350;
    } else if (vehicle === VehicleType.SEDAN) {
      hourlyRate = hours > 5 ? 350 : 375;
    } else if (vehicle === VehicleType.SUV || vehicle === VehicleType.SUV_PLUS) {
      hourlyRate = 475;
    } else if (vehicle === VehicleType.INNOVA) {
      hourlyRate = 500;
    } else {
      // Other vehicle categories remain Call for Quote.
      return result;
    }

    const total = hours * hourlyRate;

    result.total = total;
    result.breakdown.baseFare = total;
    result.displayTotal = formatFare(total);
    
    // For rental, we don't want extra charges or driver beta shown separately as they are included
    result.breakdown.driverBeta = 0;
    result.breakdown.extraCharges = 0;
    result.breakdown.distanceFare = 0;
    return result;
  }

  if (tripType === TripType.ONE_WAY && distance >= 130) {
    const longDistanceRate = OUTSTATION_ONE_WAY_LONG_RATES[vehicle] || 0;
    const baseFare = OUTSTATION_ONE_WAY_LONG_BASE_FARES[vehicle] || 0;
    const distanceFare = Math.round(distance * longDistanceRate);

    result.breakdown.baseFare = baseFare;
    result.breakdown.distanceFare = distanceFare;
    result.breakdown.billableDistance = distance;
    result.breakdown.ratePerKm = longDistanceRate;
    result.breakdown.driverBeta = 0;
    result.total = baseFare + distanceFare + hillCharge;
  } else if (tripType === TripType.ONE_WAY || tripType === TripType.LOCAL) {
    if (distance >= 130) {
      const billableDistance = Math.max(distance, 130);
      const distanceFare = Math.round(billableDistance * perKmRate);
      result.breakdown.distanceFare = distanceFare;
      result.breakdown.billableDistance = billableDistance;
      result.breakdown.ratePerKm = perKmRate;
      
      let driverBeta = 0;
      if (vehicle === VehicleType.MINI || vehicle === VehicleType.SEDAN) driverBeta = 300;
      else if (vehicle === VehicleType.SUV || vehicle === VehicleType.SUV_PLUS || vehicle === VehicleType.INNOVA) driverBeta = 400;
      
      result.breakdown.driverBeta = driverBeta;
      result.total = distanceFare + driverBeta + hillCharge;
    } else {
      const shortRates = tripType === TripType.LOCAL ? LOCAL_SHORT_RATES : ONE_WAY_SHORT_RATES;
      const rate = shortRates[vehicle] || perKmRate;
      let baseFare = 0;
      
      if (vehicle === VehicleType.MINI || vehicle === VehicleType.SEDAN) {
        if (distance <= 39) baseFare = 80;
        else if (distance <= 65) baseFare = 139;
        else baseFare = 300;
      } else if (vehicle === VehicleType.SUV || vehicle === VehicleType.SUV_PLUS) {
        if (distance <= 5) baseFare = 150;
        else if (distance <= 7) baseFare = 200;
        else if (distance <= 65) baseFare = 203;
        else baseFare = 350;
      } else if (vehicle === VehicleType.INNOVA) {
        if (distance > 5 && distance <= 65) baseFare = 203;
        else if (distance > 65) baseFare = 399;
        else return result;
      } else {
        baseFare = 80;
      }
      
      const distanceFare = Math.round(distance * rate);
      result.breakdown.distanceFare = distanceFare;
      result.breakdown.baseFare = baseFare;
      result.breakdown.billableDistance = distance;
      result.breakdown.ratePerKm = rate;
      result.total = distanceFare + baseFare + hillCharge;
    }
  } else if (tripType === TripType.ROUND_TRIP) {
    const effectiveDistance = distance * 2;
    const roundTripRate = OUTSTATION_ONE_WAY_LONG_RATES[vehicle] || 0;
    const roundTripBaseFare = OUTSTATION_ONE_WAY_LONG_BASE_FARES[vehicle] || 0;
    const distanceFare = Math.round(effectiveDistance * roundTripRate);
    const isLongRoundTrip = distance >= 100;

    if (isLongRoundTrip) {
      result.breakdown.baseFare = roundTripBaseFare;
      result.breakdown.distanceFare = distanceFare;
      result.breakdown.billableDistance = effectiveDistance;
      result.breakdown.ratePerKm = roundTripRate;
      result.breakdown.driverBeta = 0;
      result.breakdown.extraDaysFare = 0;
      result.breakdown.waitingCharge = 0;
      result.total = roundTripBaseFare + distanceFare + hillCharge;
      result.breakdown.extraCharges = roundTripBaseFare + hillCharge;
      result.displayTotal = result.total > 0 ? formatFare(result.total) : 'Call for Quote';
      return result;
    }

    // Distances below the round-trip threshold are normalized to LOCAL by calculateFare.
    // Keep this fallback branch for any direct callers that have not normalized yet.
    const distanceFareAtExistingRate = Math.round(effectiveDistance * perKmRate);
    result.breakdown.distanceFare = distanceFareAtExistingRate;
    result.breakdown.billableDistance = effectiveDistance;
    result.breakdown.ratePerKm = perKmRate;
    
    result.breakdown.extraDaysFare = 0;

   let driverBetaPerDay = 0;

if (distance > 38) {
  if (vehicle === VehicleType.MINI || vehicle === VehicleType.SEDAN)
    driverBetaPerDay = 300;
  else if (
    vehicle === VehicleType.SUV ||
    vehicle === VehicleType.SUV_PLUS ||
    vehicle === VehicleType.INNOVA
  )
    driverBetaPerDay = 400;
}

result.breakdown.driverBeta = days * driverBetaPerDay;

    // Waiting charge (Only for One Way if days=1, user requested to remove for round trip)
    result.breakdown.waitingCharge = 0;
    
    result.total = distanceFareAtExistingRate + result.breakdown.extraDaysFare + result.breakdown.driverBeta + result.breakdown.waitingCharge + hillCharge;
  }

  result.breakdown.extraCharges = (result.breakdown.baseFare || 0) + (result.breakdown.extraDaysFare || 0) + (result.breakdown.waitingCharge || 0) + (result.breakdown.hillCharge || 0);

  if (result.total > 0) {
    result.displayTotal = formatFare(result.total);
  }

  return result;
};

const getFare = (distance: number, vehicle: VehicleType, tripType: TripType = TripType.ONE_WAY, localPackage?: string, days: number = 1): string => {
  return calculateFareDetails(distance, vehicle, tripType, localPackage, days).displayTotal;
};

const LOCAL_PACKAGES = [
  { id: '1hr10km', label: '1 Hr / 10 Km' },
  { id: '2hr20km', label: '2 Hrs / 20 Km' },
  { id: '3hr30km', label: '3 Hrs / 30 Km' },
  { id: '4hr40km', label: '4 Hrs / 40 Km' },
  { id: '5hr50km', label: '5 Hrs / 50 Km' },
  { id: '6hr60km', label: '6 Hrs / 60 Km' },
  { id: '7hr70km', label: '7 Hrs / 70 Km' },
  { id: '8hr80km', label: '8 Hrs / 80 Km' },
  { id: '9hr90km', label: '9 Hrs / 90 Km' },
  { id: '10hr100km', label: '10 Hrs / 100 Km' },
  { id: '11hr110km', label: '11 Hrs / 110 Km' },
  { id: '12hr120km', label: '12 Hrs / 120 Km' },
];

const VEHICLE_CONFIG = [
  { 
    type: VehicleType.MINI, 
    label: 'MINI / ANY SEDAN', 
    image: '/images/car_etios.svg', 
    capacity: 4,
    passengerLabel: '4 Passengers',
    description: 'ANY SEDAN'
  },
  { 
    type: VehicleType.SEDAN, 
    label: 'Sedan', 
    image: '/images/sedan.webp',
    capacity: 4,
    passengerLabel: '4 Passengers',
    description: 'SEDAN'
  },
  { 
    type: VehicleType.SUV, 
    label: 'SUV', 
    image: '/images/car_suv.svg', 
    capacity: 6,
    passengerLabel: '6–7 Passengers',
    description: '6-7 MEMBERS'
  },
  { 
    type: VehicleType.INNOVA, 
    label: 'Innova', 
    image: '/images/car_innova.svg', 
    capacity: 7,
    passengerLabel: '7 Passengers',
    description: 'INNOVA'
  },
  { 
    type: VehicleType.TEMPO_TRAVELLER, 
    label: 'Traveller', 
    image: '/images/tempo travaller.webp',
    capacity: 12,
    passengerLabel: '12–18 Passengers',
    description: '(12-18 seats)'
  },
  { 
    type: VehicleType.TOURIST_BUS, 
    label: 'Tourist Bus', 
    image: '/images/bus.webp',
    capacity: 40,
    passengerLabel: '20–55 Passengers',
    description: '(20-55 seats)'
  },
  { 
    type: VehicleType.CUSTOM, 
    label: 'Custom', 
    image: '', 
    capacity: 'Any',
    passengerLabel: '',
    description: 'Any type of vehicle available'
  },
];

const vehicleImageUrls = VEHICLE_CONFIG
  .map((vehicle) => vehicle.image)
  .filter((image): image is string => Boolean(image));
const preloadedVehicleImages = new Set<string>();

const preloadVehicleImages = () => {
  vehicleImageUrls.forEach((src) => {
    if (preloadedVehicleImages.has(src)) return;
    preloadedVehicleImages.add(src);
    const image = new Image();
    image.decoding = 'async';
    image.src = src;
  });
};

const InputWrapper = memo(({ children, icon: Icon, label }: { children: React.ReactNode; icon: any; label?: string }) => (
  <div className="relative group w-full">
    {label && <label className="block text-[9px] font-bold text-slate-400  uppercase tracking-widest mb-1.5 ml-1">{label}</label>}
    <div className="relative">
      <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-[#C81E38] transition-colors duration-300 pointer-events-none z-10">
        <Icon size={16} />
      </div>
      {children}
    </div>
  </div>
));

const LocationSearchOverlay = ({ type, onSelect, onClose, googleLoaded, initialValue }: { 
  type: 'pickup' | 'drop', 
  onSelect: (address: string, placeData?: PlaceData) => void, 
  onClose: () => void,
  googleLoaded: boolean,
  initialValue: string
}) => {
  const [query, setQuery] = useState(initialValue);
  const [predictions, setPredictions] = useState<any[]>([]);
  const service = useRef<any>(null);
  const [loadingItem, setLoadingItem] = useState(false);
  const [clickedToType, setClickedToType] = useState(false);
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const handleUseGPS = () => {
    if (!navigator.geolocation) {
      setGpsError("GPS is not supported by your browser.");
      return;
    }

    setLocating(true);
    setGpsError(null);

    const onSuccess = (position: any) => {
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      if (googleLoaded && (window as any).google?.maps?.Geocoder) {
        const geocoder = new (window as any).google.maps.Geocoder();
        geocoder.geocode({ location: { lat, lng } }, (results: any, status: string) => {
          setLocating(false);
          if (status === 'OK' && results && results[0]) {
            const formattedAddress = results[0].formatted_address;
            onSelect(formattedAddress, {
              address: formattedAddress,
              placeId: results[0].place_id,
              lat,
              lng
            });
          } else {
            setGpsError("Failed to resolve address. Using coordinates.");
            onSelect(`${lat.toFixed(6)}, ${lng.toFixed(6)}`, {
              address: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
              lat,
              lng
            });
          }
        });
      } else {
        setLocating(false);
        onSelect(`${lat.toFixed(6)}, ${lng.toFixed(6)}`, {
          address: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
          lat,
          lng
        });
      }
    };

    const onError = (error: any) => {
      setLocating(false);
      setGpsError(getGeolocationErrorMessage(error));
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      onError,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const fetchPlaceDetails = (placeId: string): Promise<any> => {
    return new Promise((resolve, reject) => {
      try {
        const dummyNode = document.createElement('div');
        const s = new (window as any).google.maps.places.PlacesService(dummyNode);
        s.getDetails({
          placeId,
          fields: ['formatted_address', 'geometry', 'place_id']
        }, (place: any, status: string) => {
          if (status === 'OK' && place) {
            resolve(place);
          } else {
            reject(status);
          }
        });
      } catch (err) {
        reject(err);
      }
    });
  };

  useEffect(() => {
    if (googleLoaded && (window as any).google?.maps?.places) {
      service.current = new (window as any).google.maps.places.AutocompleteService();
    }
  }, [googleLoaded]);

  // Handle body scroll lock and hiding other layout components on mobile
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('mobile-search-active');
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.classList.remove('mobile-search-active');
    };
  }, []);

  useEffect(() => {
    if (query.length > 0 && service.current) {
      const COIMBATORE_CENTER = new (window as any).google.maps.LatLng(11.0168, 76.9558);
      
      // 1. Search with Coimbatore bias
      service.current.getPlacePredictions({ 
        input: query, 
        componentRestrictions: { country: 'in' },
        location: COIMBATORE_CENTER,
        radius: 50000 
      }, (cbeResults: any) => {
        // 2. Search without location bias
        service.current.getPlacePredictions({
          input: query,
          componentRestrictions: { country: 'in' }
        }, (allResults: any) => {
          const map = new Map();

          // Coimbatore results first
          (cbeResults || []).forEach((item: any) => {
            if (item && item.place_id) {
              map.set(item.place_id, item);
            }
          });

          // Then all other results
          (allResults || []).forEach((item: any) => {
            if (item && item.place_id && !map.has(item.place_id)) {
              map.set(item.place_id, item);
            }
          });

          setPredictions(Array.from(map.values()));
        });
      });
    } else {
      setPredictions([]);
    }
  }, [query]);

  return (
    <div className="mobile-search-overlay fixed inset-0 bg-white z-[9999] flex flex-col animate-in slide-in-from-bottom-5 duration-300 h-[100dvh] overflow-hidden">
      <style>{`
        .mobile-search-active nav {
          display: none !important;
        }
        .mobile-search-active footer {
          display: none !important;
        }
        .mobile-search-active [aria-label="Call for Booking"] {
          display: none !important;
        }
        .mobile-search-active .fixed.bottom-0 {
          display: none !important;
        }
        .mobile-search-active [aria-label="Chat Support"] {
          display: none !important;
        }
      `}</style>
      <div className="flex flex-col px-4 pb-4 pt-[calc(env(safe-area-inset-top,1rem)+16px)] bg-white  border-b border-slate-100 ">
        <div className="flex items-center justify-between mb-4">
          <button 
            onClick={onClose} 
            className="flex items-center gap-1 text-[#C81E38] hover:bg-slate-50  p-2 -ml-2 rounded-xl transition-all min-h-[44px]"
          >
            <ArrowLeft size={20} />
            <span className="text-[11px] font-black uppercase tracking-widest">Back</span>
          </button>
          <h2 className="text-[12px] font-black uppercase tracking-tight text-slate-400 ">
            {type === 'pickup' ? 'Select Pickup Point' : 'Select Destination'}
          </h2>
          <button 
            onClick={onClose}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200   text-slate-700  text-[10px] font-black uppercase tracking-widest rounded-xl transition-all border border-slate-250  shadow-sm min-h-[44px]"
          >
            Cancel
          </button>
        </div>
        
        <div className="relative">
          <input 
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setClickedToType(true);
            }}
            onClick={() => setClickedToType(true)}
            onFocus={() => setClickedToType(true)}
            placeholder={type === 'pickup' ? "Enter pickup location..." : "Enter destination..."}
            className={`w-full bg-slate-100  border-2 border-transparent focus:border-[#C81E38]/20 rounded-2xl pl-12 ${type === 'pickup' ? 'pr-24' : 'pr-12'} py-4 min-h-[48px] text-[13px] font-bold outline-none  transition-all shadow-inner`}
          />
          <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-[#C81E38]" size={18} />
          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2 z-10">
            {type === 'pickup' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleUseGPS();
                }}
                disabled={locating}
                className="w-9 h-9 bg-[#C81E38] hover:bg-[#A9182F] text-white rounded-full flex items-center justify-center transition-all shadow-md active:scale-90 cursor-pointer"
                title="Use current GPS location"
              >
                <Locate size={16} className={`stroke-[3px] ${locating ? 'animate-spin' : ''}`} />
              </button>
            )}
            {query && (
              <button 
                onClick={() => {
                  setQuery('');
                  setClickedToType(true);
                }}
                className="w-8 h-8 bg-slate-200  rounded-full flex items-center justify-center text-[10px] font-bold text-slate-500 hover:text-rose-500 cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>
        {gpsError && (
          <div className="mt-2 p-2.5 bg-rose-50  border border-rose-200  rounded-xl flex items-center gap-2 text-rose-800  text-[11px] font-semibold">
            <AlertTriangle size={14} className="shrink-0 text-[#C81E38]" />
            <span>{gpsError}</span>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-2 space-y-1 pb-[calc(env(safe-area-inset-bottom,16px)+32px)] overscroll-contain">
        {predictions.length > 0 ? (
          predictions.map((p) => (
            <button 
              key={p.place_id}
              disabled={loadingItem}
              onClick={async () => {
                setLoadingItem(true);
                try {
                  const placeDetails = await fetchPlaceDetails(p.place_id);
                  const lat = typeof placeDetails.geometry?.location?.lat === 'function' ? placeDetails.geometry.location.lat() : placeDetails.geometry?.location?.lat;
                  const lng = typeof placeDetails.geometry?.location?.lng === 'function' ? placeDetails.geometry.location.lng() : placeDetails.geometry?.location?.lng;
                  
                  if (!placeDetails.geometry || !placeDetails.place_id || typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) {
                    localizedAlert("Selected location details are incomplete or invalid. Please select a specific address.");
                    setLoadingItem(false);
                    return;
                  }

                  const pData = {
                    address: placeDetails.formatted_address || p.description,
                    placeId: placeDetails.place_id,
                    lat,
                    lng
                  };
                  setLoadingItem(false);
                  onSelect(pData.address, pData);
                } catch (err) {
                  console.error("Failed to fetch place details:", err);
                  setLoadingItem(false);
                  onSelect(p.description);
                }
              }}
              className="w-full flex items-start gap-4 p-4 hover:bg-slate-50  rounded-2xl transition-colors text-left group border-b border-slate-50  last:border-none"
            >
              <div className="bg-slate-100 p-2.5 rounded-xl text-slate-400">
                <MapPin size={18} />
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-semibold text-[#C81E38]  leading-5">
                  <span translate="no">{p.structured_formatting?.main_text || p.description}</span>
                </div>

                <div className="text-[12px] text-slate-900  mt-1 leading-5 break-words font-medium">
                  <span translate="no">{p.structured_formatting?.secondary_text || p.description}</span>
                </div>
              </div>
            </button>
          ))
        ) : query ? (
          <div className="p-6 text-center text-slate-400  text-xs font-semibold">
            No matching locations found for "<span translate="no">{query}</span>"
          </div>
        ) : (
          <div className="p-6 text-center text-slate-400  text-xs font-semibold">
            Type a location to search...
          </div>
        )}
      </div>
    </div>
  );
};

export const BookingForm: React.FC<{ forceMapActive?: boolean; onMapBack?: () => void; onMapActiveChange?: (active: boolean) => void }> = ({ forceMapActive = false, onMapBack, onMapActiveChange }) => {
  const { language } = useLanguage();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const stepRef = useRef(1);
  useEffect(() => { stepRef.current = step; }, [step]);

  // Load vehicle art during the mobile step so Select Vehicle can paint from cache.
  useEffect(() => {
    if (step === 2) preloadVehicleImages();
  }, [step]);

  const [isMobileScreen, setIsMobileScreen] = useState(false);
  const isAndroidBrowser = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileScreen(window.innerWidth < 768);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  type SheetPosition = 'collapsed' | 'half' | 'expanded';
  const [sheetPosition, setSheetPosition] = useState<SheetPosition>('half');
  const isSheetExpanded = sheetPosition !== 'collapsed';
  const suppressSheetClick = useRef(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetPointerId = useRef<number | null>(null);
  const sheetPointerStartY = useRef<number | null>(null);
  const sheetPointerStartTime = useRef(0);
  const sheetPointerStartPosition = useRef<SheetPosition>('half');
  const sheetPointerScrollContainer = useRef<HTMLElement | null>(null);
  const sheetPointerActive = useRef(false);
  const sheetPointerIsAndroid = useRef(false);
  const sheetPointerStartOffset = useRef(0);
  const sheetDragOffsetRef = useRef(0);
  const sheetPendingOffsetRef = useRef<number | null>(null);
  const sheetDragFrameRef = useRef<number | null>(null);
  const sheetSnapFrameRef = useRef<number | null>(null);
  const sheetCleanupTimerRef = useRef<number | null>(null);
  const [isSheetDragging, setIsSheetDragging] = useState(false);

  const getSheetHeights = () => {
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const collapsedHeight = 76;
    const halfHeight = Math.max(240, viewportHeight * 0.62);
    const expandedHeight = Math.max(halfHeight, viewportHeight * 0.85);
    return { collapsedHeight, halfHeight, expandedHeight };
  };

  const getSheetHeight = (position: SheetPosition) => {
    const { collapsedHeight, halfHeight, expandedHeight } = getSheetHeights();
    return position === 'collapsed' ? collapsedHeight : position === 'expanded' ? expandedHeight : halfHeight;
  };

  const getSheetOffsetBounds = (position: SheetPosition) => {
    const { collapsedHeight, halfHeight, expandedHeight } = getSheetHeights();
    const height = position === 'collapsed' ? collapsedHeight : position === 'expanded' ? expandedHeight : halfHeight;
    return {
      min: -(expandedHeight - height),
      max: height - collapsedHeight,
    };
  };

  const getNearestSheetPosition = (height: number): SheetPosition => {
    const positions: SheetPosition[] = ['collapsed', 'half', 'expanded'];
    return positions.reduce((nearest, position) =>
      Math.abs(getSheetHeight(position) - height) < Math.abs(getSheetHeight(nearest) - height)
        ? position
        : nearest
    , 'half' as SheetPosition);
  };

  const clearSheetCleanupTimer = () => {
    if (sheetCleanupTimerRef.current !== null) {
      window.clearTimeout(sheetCleanupTimerRef.current);
      sheetCleanupTimerRef.current = null;
    }
  };

  const cancelSheetFrames = () => {
    if (sheetDragFrameRef.current !== null) {
      window.cancelAnimationFrame(sheetDragFrameRef.current);
      sheetDragFrameRef.current = null;
    }
    if (sheetSnapFrameRef.current !== null) {
      window.cancelAnimationFrame(sheetSnapFrameRef.current);
      sheetSnapFrameRef.current = null;
    }
  };

  const getSheetVisualOffset = () => {
    if (!sheetRef.current) return 0;
    const transform = window.getComputedStyle(sheetRef.current).transform;
    if (!transform || transform === 'none') return 0;
    return new DOMMatrixReadOnly(transform).m42;
  };

  const flushAndroidSheetTransform = () => {
    if (sheetDragFrameRef.current !== null) {
      window.cancelAnimationFrame(sheetDragFrameRef.current);
      sheetDragFrameRef.current = null;
    }
    const pendingOffset = sheetPendingOffsetRef.current;
    if (pendingOffset !== null && sheetRef.current && sheetPointerIsAndroid.current) {
      sheetRef.current.style.transform = `translate3d(0, ${pendingOffset}px, 0)`;
    }
    sheetPendingOffsetRef.current = null;
  };

  const scheduleAndroidSheetTransform = (offset: number) => {
    sheetPendingOffsetRef.current = offset;
    if (sheetDragFrameRef.current !== null) return;

    sheetDragFrameRef.current = window.requestAnimationFrame(() => {
      sheetDragFrameRef.current = null;
      const pendingOffset = sheetPendingOffsetRef.current;
      if (pendingOffset === null || !sheetRef.current || !sheetPointerActive.current) return;
      sheetRef.current.style.transform = `translate3d(0, ${pendingOffset}px, 0)`;
      sheetPendingOffsetRef.current = null;
    });
  };

  const resetSheetPointer = (animateBack = false) => {
    const wasActive = sheetPointerActive.current;
    const wasAndroid = sheetPointerIsAndroid.current;
    if (wasAndroid) flushAndroidSheetTransform();
    else cancelSheetFrames();
    clearSheetCleanupTimer();

    sheetPointerId.current = null;
    sheetPointerStartY.current = null;
    sheetPointerScrollContainer.current = null;
    sheetPointerActive.current = false;
    sheetPointerIsAndroid.current = false;
    sheetPointerStartOffset.current = 0;
    sheetDragOffsetRef.current = 0;
    if (sheetRef.current) {
      const restingTransform = wasAndroid ? 'translate3d(0, 0, 0)' : 'translateY(0px)';
      if (animateBack && wasActive) {
        sheetRef.current.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
        sheetSnapFrameRef.current = window.requestAnimationFrame(() => {
          sheetSnapFrameRef.current = null;
          if (sheetRef.current) sheetRef.current.style.transform = restingTransform;
        });
        sheetCleanupTimerRef.current = window.setTimeout(() => {
          sheetCleanupTimerRef.current = null;
          if (sheetRef.current) {
            sheetRef.current.style.touchAction = '';
            sheetRef.current.style.transition = '';
          }
        }, 200);
      } else {
        sheetRef.current.style.transform = restingTransform;
        sheetRef.current.style.touchAction = '';
        sheetRef.current.style.transition = '';
      }
    }
    setIsSheetDragging(false);
  };

  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMobileScreen || !isMapActive || isKeyboardVisible || !e.isPrimary) return;

    const target = e.target as HTMLElement;
    const scrollContainer = target.closest<HTMLElement>('.app-scroll');
    const dragSurface = target.closest<HTMLElement>('[data-sheet-drag-surface]');
    const androidDragSurface = isAndroidBrowser
      ? target.closest<HTMLElement>('[data-sheet-android-drag-surface]')
      : null;
    if (target.closest('input, textarea, select, button, a')) return;

    // Claim the primary pointer immediately on the sheet's blank surface.
    // Form content remains available for native scrolling and text input.
    const canDragSheet = Boolean(dragSurface || androidDragSurface) || !isSheetExpanded || !scrollContainer || target === scrollContainer;
    if (isSheetExpanded && scrollContainer && !canDragSheet) return;

    // If the form is already scrolled, let Android consume this gesture to
    // return the form to its top before a later downward gesture collapses it.
    if (isSheetExpanded && scrollContainer && scrollContainer.scrollTop > 0) return;

    clearSheetCleanupTimer();
    cancelSheetFrames();
    const startOffset = getSheetVisualOffset();
    sheetPointerIsAndroid.current = isAndroidBrowser && e.pointerType === 'touch';
    sheetPointerId.current = e.pointerId;
    sheetPointerStartY.current = e.clientY;
    sheetPointerStartTime.current = Date.now();
    sheetPointerStartPosition.current = sheetPosition;
    sheetPointerScrollContainer.current = scrollContainer;
    sheetPointerActive.current = canDragSheet;
    sheetPointerStartOffset.current = startOffset;

    if (canDragSheet) {
      if (sheetRef.current) {
        sheetRef.current.style.touchAction = 'none';
        sheetRef.current.style.transition = 'none';
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // The browser may cancel a touch before capture is established.
      }
      setIsSheetDragging(true);
    }
  };

  const handleSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isKeyboardVisible) return;
    if (sheetPointerId.current !== e.pointerId || sheetPointerStartY.current === null) return;

    const diff = e.clientY - sheetPointerStartY.current;
    if (!sheetPointerActive.current) {
      if (Math.abs(diff) < 1) return;
      sheetPointerActive.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // The browser may cancel a touch before capture is established.
      }
      setIsSheetDragging(true);
    }

    // Prevent page movement only after a deliberate sheet drag has started.
    e.preventDefault();
    const bounds = getSheetOffsetBounds(sheetPointerStartPosition.current);
    const offset = Math.min(bounds.max, Math.max(bounds.min, sheetPointerStartOffset.current + diff));
    sheetDragOffsetRef.current = offset;
    if (sheetRef.current) {
      if (sheetPointerIsAndroid.current) {
        scheduleAndroidSheetTransform(offset);
      } else {
        sheetRef.current.style.transform = `translateY(${offset}px)`;
      }
    }
    scheduleMapCameraAdjustment();
  };

  const finishSheetGesture = (position: SheetPosition, e: React.PointerEvent<HTMLDivElement>) => {
    const wasAndroid = sheetPointerIsAndroid.current;
    if (wasAndroid) flushAndroidSheetTransform();
    else cancelSheetFrames();
    clearSheetCleanupTimer();

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Pointer capture may already have been released by Android.
    }

    sheetPointerId.current = null;
    sheetPointerStartY.current = null;
    sheetPointerScrollContainer.current = null;
    sheetPointerActive.current = false;
    sheetPointerIsAndroid.current = false;
    sheetPointerStartOffset.current = 0;
    setSheetPosition(position);
    setIsSheetDragging(false);

    if (sheetRef.current) {
      sheetRef.current.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)';
      sheetSnapFrameRef.current = requestAnimationFrame(() => {
        sheetSnapFrameRef.current = null;
        if (sheetRef.current) {
          sheetRef.current.style.transform = wasAndroid ? 'translate3d(0, 0, 0)' : 'translateY(0px)';
        }
      });
    }

    sheetCleanupTimerRef.current = window.setTimeout(() => {
      sheetCleanupTimerRef.current = null;
      sheetDragOffsetRef.current = 0;
      if (sheetRef.current) {
        sheetRef.current.style.touchAction = '';
        sheetRef.current.style.transition = '';
      }
    }, 320);
    scheduleSettledMapCameraAdjustment();
  };

  const handleSheetPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isKeyboardVisible) {
      resetSheetPointer();
      return;
    }
    if (sheetPointerId.current !== e.pointerId || sheetPointerStartY.current === null) return;

    const diff = e.clientY - sheetPointerStartY.current;
    const duration = Date.now() - sheetPointerStartTime.current;
    if (Math.abs(diff) > 10) suppressSheetClick.current = true;

    if (sheetPointerActive.current) {
      const startPosition = sheetPointerStartPosition.current;
      const startHeight = getSheetHeight(startPosition);
      const currentHeight = startHeight - sheetDragOffsetRef.current;
      const velocity = duration > 0 ? diff / duration : 0;
      const projectedHeight = currentHeight - velocity * 160;
      let nextPosition = getNearestSheetPosition(projectedHeight);

      // A decisive flick advances one snap point in its travel direction.
      if (Math.abs(velocity) > 0.45) {
        const positions: SheetPosition[] = ['collapsed', 'half', 'expanded'];
        const startIndex = positions.indexOf(startPosition);
        const nextIndex = velocity < 0 ? Math.min(positions.length - 1, startIndex + 1) : Math.max(0, startIndex - 1);
        nextPosition = positions[nextIndex];
      }

      finishSheetGesture(nextPosition, e);
      return;
    }

    resetSheetPointer();
  };

  const handleSheetPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Pointer capture may already be released by the browser.
    }
    resetSheetPointer(true);
  };

  const [mapNode, setMapNode] = useState<HTMLDivElement | null>(null);
  const pickupRef = useRef<HTMLInputElement>(null);
  const dropRef = useRef<HTMLInputElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);

  const mapInstance = useRef<any>(null);
  const directionsService = useRef<any>(null);
  const directionsRenderer = useRef<any>(null);
  const pickupAutocomplete = useRef<any>(null);
  const dropAutocomplete = useRef<any>(null);

  const [googleLoaded, setGoogleLoaded] = useState(false);
  const [indiaToday, setIndiaToday] = useState('');
  const [serverTimeStatus, setServerTimeStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [serverTimeError, setServerTimeError] = useState('');
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const loadGoogleMaps = useCallback(() => {
    return loadGoogleMapsScript().then(() => setGoogleLoaded(true));
  }, []);

  const getTomorrowDate = () => {
    if (!indiaToday) return '';
    const parts = indiaToday.split('-');
    const dt = new Date(Date.UTC(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10) + 1));
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };
  const tomorrowStr = getTomorrowDate();

  const [formData, setFormData] = useState<BookingDetails>({
    phone: '',
    pickup: '',
    drop: '',
    date: indiaToday,
    time: '',
    numberOfDays: '1',
    waitingHours: '0',
    vehicleType: VehicleType.MINI,
    tripType: TripType.LOCAL,
    localPackage: '',
    isHillStation: false,
    distance: '',
    rawDistance: 0,
    estimatedFare: '',
  });
  // The camera reads coordinates without subscribing to phone-number keystrokes.
  const selectedMapLocationsRef = useRef<{ pickup?: PlaceData; drop?: PlaceData }>({});
  selectedMapLocationsRef.current = { pickup: formData.pickupData, drop: formData.dropData };

  const authoritativeClockRef = useRef<{ timestamp: number; receivedAt: number } | null>(null);
  const manualDateRef = useRef(false);
  const manualTimeRef = useRef(false);

  const [mobileSearchType, setMobileSearchType] = useState<null | 'pickup' | 'drop'>(null);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [keyboardViewport, setKeyboardViewport] = useState<{ height: number; offsetTop: number } | null>(null);
  const keyboardVisibleRef = useRef(false);
  const layoutViewportHeightRef = useRef<number | null>(null);
  const layoutViewportWidthRef = useRef<number | null>(null);
  const keyboardViewportFrameRef = useRef<number | null>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fareTermsExpanded, setFareTermsExpanded] = useState(false);
  const [whatsappFallback, setWhatsappFallback] = useState<{ url: string; message: string } | null>(null);
  const whatsappFallbackBookingRef = useRef<string | null>(null);

  useEffect(() => {
    if (step !== 4) setWhatsappFallback(null);
  }, [step]);
  
  const [locatingPickup, setLocatingPickup] = useState(false);
  const [gpsErrorPickup, setGpsErrorPickup] = useState<string | null>(null);

  const handleDesktopUseGPS = () => {
    if (!navigator.geolocation) {
      setGpsErrorPickup("GPS is not supported by your browser.");
      return;
    }

    setLocatingPickup(true);
    setGpsErrorPickup(null);

    const onSuccess = (position: any) => {
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      if (googleLoaded && (window as any).google?.maps?.Geocoder) {
        const geocoder = new (window as any).google.maps.Geocoder();
        geocoder.geocode({ location: { lat, lng } }, (results: any, status: string) => {
          setLocatingPickup(false);
          if (status === 'OK' && results && results[0]) {
            const formattedAddress = results[0].formatted_address;
            const pData = {
              address: formattedAddress,
              placeId: results[0].place_id,
              lat,
              lng
            };
            setFormData(prev => ({ ...prev, pickup: formattedAddress, pickupData: pData }));
            if (pickupRef.current) pickupRef.current.value = formattedAddress;
          } else {
            const coords = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
            const pData = {
              address: coords,
              lat,
              lng
            };
            setFormData(prev => ({ ...prev, pickup: coords, pickupData: pData }));
            if (pickupRef.current) pickupRef.current.value = coords;
            setGpsErrorPickup("Failed to resolve address. Using coordinates.");
          }
        });
      } else {
        setLocatingPickup(false);
        const coords = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
        const pData = {
          address: coords,
          lat,
          lng
        };
        setFormData(prev => ({ ...prev, pickup: coords, pickupData: pData }));
        if (pickupRef.current) pickupRef.current.value = coords;
      }
    };

    const onError = (error: any) => {
      setLocatingPickup(false);
      setGpsErrorPickup(getGeolocationErrorMessage(error));
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      onError,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const sessionLeadId = useRef(savedLeadId());
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    setFormData(prev => ({ ...prev, leadId: sessionLeadId.current }));
  }, []);

  const refreshFromAuthoritativeClock = useCallback(() => {
    const clock = authoritativeClockRef.current;
    if (!clock) return false;

    const timestamp = clock.timestamp + (performance.now() - clock.receivedAt);
    const { date, time } = formatIstDateTime(timestamp);
    setIndiaToday(date);
    setFormData(prev => ({
      ...prev,
      date: manualDateRef.current ? prev.date : date,
      time: manualTimeRef.current ? prev.time : time,
    }));
    return true;
  }, []);

  const syncAuthoritativeTime = useCallback(async () => {
    setServerTimeStatus('loading');
    setServerTimeError('');

    const requestStartedAt = performance.now();
    try {
      const response = await fetch('/api/current-time', { cache: 'no-store' });
      if (!response.ok) throw new Error(`Time service returned ${response.status}`);

      const payload = await response.json() as { timestamp?: number };
      const serverTimestamp = Number(payload.timestamp);
      const receivedAt = performance.now();
      if (!Number.isFinite(serverTimestamp)) throw new Error('Time service returned an invalid timestamp');

      // Approximate the timestamp at the midpoint of the request so validation
      // remains independent of the device wall clock after the response arrives.
      const midpointTimestamp = serverTimestamp + (receivedAt - requestStartedAt) / 2;
      authoritativeClockRef.current = { timestamp: midpointTimestamp, receivedAt };
      refreshFromAuthoritativeClock();
      setServerTimeStatus('ready');
    } catch (error) {
      // Keep the last trusted clock and its monotonic progression when the
      // endpoint is temporarily unavailable. A first-load failure remains a
      // blocking error rather than falling back to the device clock.
      setServerTimeStatus(authoritativeClockRef.current ? 'ready' : 'error');
      setServerTimeError('Official IST time could not be loaded. Please retry before continuing.');
      console.error('Authoritative time sync failed:', error);
    }
  }, [refreshFromAuthoritativeClock]);

  useEffect(() => {
    let idleId: number | undefined;
    let timeoutId: ReturnType<typeof globalThis.setTimeout> | undefined;
    const refreshDisplay = () => { refreshFromAuthoritativeClock(); };
    const sync = () => { void syncAuthoritativeTime(); };
    const resume = () => {
      if (document.visibilityState !== 'hidden') sync();
    };

    if ('requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(sync, { timeout: 2000 });
    } else {
      timeoutId = globalThis.setTimeout(sync, 0);
    }

    const displayTimer = window.setInterval(refreshDisplay, 15_000);
    window.addEventListener('focus', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);

    return () => {
      if (idleId !== undefined && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      window.clearInterval(displayTimer);
      window.removeEventListener('focus', resume);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [refreshFromAuthoritativeClock, syncAuthoritativeTime]);

  // 🔥 Google Autocomplete Light Theme Injection
useEffect(() => {
  const style = document.createElement("style");
style.innerHTML = `
  .pac-container {
    background-color: #ffffff !important;
    border-radius: 16px !important;
    border: 1px solid #e5e7eb !important;
    box-shadow: 0 20px 40px rgba(0,0,0,0.15) !important;
    padding: 6px 0 !important;
    z-index: 10000 !important;
    max-height: 400px !important; /* allow scrolling for long lists */
    overflow-y: auto !important;
  }

  .pac-item {
    padding: 12px 16px !important;
    font-size: 14px !important;
    font-weight: 700 !important;
    color: #111827 !important;
    transition: all 0.2s ease !important;
    display: flex !important;
    flex-direction: column !important;
    white-space: normal !important; /* allow full address wrap */
  }

  .pac-item .pac-item-query {
    font-weight: 900 !important;
    color: #C81E38 !important; /* custom highlight */
  }

  .pac-item .pac-item-subtitle {
    font-weight: 400 !important;
    font-size: 12px !important;
    color: #6b7280 !important;
  }

  .pac-item:hover {
    background-color: #f3f4f6 !important;
  }

  /* Subtle "Powered by Google" */
  .pac-logo:after {
    opacity: 0.6 !important;
  }

  /* Elegant thin scrollbar */
  .app-scroll::-webkit-scrollbar {
    width: 4px;
  }
  .app-scroll::-webkit-scrollbar-track {
    background: transparent;
  }
  .app-scroll::-webkit-scrollbar-thumb {
    background: #e2e8f0;
    border-radius: 10px;
  }
  .dark .app-scroll::-webkit-scrollbar-thumb {
    background: #334155;
  }
  .app-scroll { scrollbar-width: thin; scrollbar-color: #e2e8f0 transparent; touch-action: pan-y; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch; }
  .dark .app-scroll { scrollbar-color: #334155 transparent; }
`;
  document.head.appendChild(style);

  return () => {
    document.head.removeChild(style);
  };
}, []);


  // Initialize Autocomplete (Always active for inputs)
  useEffect(() => {
    if (!googleLoaded) return;

    try {
      const COIMBATORE_BOUNDS = new google.maps.LatLngBounds(
        new google.maps.LatLng(10.60, 76.65),
        new google.maps.LatLng(11.35, 77.10)
      );

      const options = {
        bounds: COIMBATORE_BOUNDS,
        strictBounds: false,
        componentRestrictions: { country: "in" },
        locationBias: COIMBATORE_BOUNDS,
        fields: ["formatted_address", "geometry", "place_id"],
      };

      if (pickupRef.current && !(pickupRef.current as any).__autocompleteInitialized) {
        (pickupRef.current as any).__autocompleteInitialized = true;
        pickupAutocomplete.current = new google.maps.places.Autocomplete(pickupRef.current, options);
        pickupAutocomplete.current.addListener('place_changed', () => {
          const place = pickupAutocomplete.current.getPlace();
          if (place) {
            const lat = typeof place.geometry?.location?.lat === 'function' ? place.geometry.location.lat() : place.geometry?.location?.lat;
            const lng = typeof place.geometry?.location?.lng === 'function' ? place.geometry.location.lng() : place.geometry?.location?.lng;

            if (!place.geometry || !place.place_id || typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) {
              localizedAlert("Selected location details are incomplete or invalid. Please select a specific address.");
              if (pickupRef.current) pickupRef.current.value = '';
              setFormData(prev => ({ ...prev, pickup: '', pickupData: undefined }));
              return;
            }

            const pData = {
              address: place.formatted_address || place.name || '',
              placeId: place.place_id,
              lat,
              lng
            };
            setFormData(prev => ({ ...prev, pickup: pData.address, pickupData: pData }));
          }
        });
      }

      if (dropRef.current && !(dropRef.current as any).__autocompleteInitialized) {
        (dropRef.current as any).__autocompleteInitialized = true;
        dropAutocomplete.current = new google.maps.places.Autocomplete(dropRef.current, options);
        dropAutocomplete.current.addListener('place_changed', () => {
          const place = dropAutocomplete.current.getPlace();
          if (place) {
            const lat = typeof place.geometry?.location?.lat === 'function' ? place.geometry.location.lat() : place.geometry?.location?.lat;
            const lng = typeof place.geometry?.location?.lng === 'function' ? place.geometry.location.lng() : place.geometry?.location?.lng;

            if (!place.geometry || !place.place_id || typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) {
              localizedAlert("Selected location details are incomplete or invalid. Please select a specific address.");
              if (dropRef.current) dropRef.current.value = '';
              setFormData(prev => ({ ...prev, drop: '', dropData: undefined }));
              return;
            }

            const pData = {
              address: place.formatted_address || place.name || '',
              placeId: place.place_id,
              lat,
              lng
            };
            setFormData(prev => ({ ...prev, drop: pData.address, dropData: pData }));
          }
        });
      }
    } catch (e) {
      console.error("Autocomplete Initialization Error:", e);
    }
  }, [googleLoaded, step, formData.tripType]);

  // Initialize Map (Only when visible)
  useEffect(() => {
    if (!googleLoaded || !mapNode) {
      // Reset instances if container is gone
      mapInstance.current = null;
      directionsRenderer.current = null;
      setMapReady(false);
      return;
    }
    if (mapInstance.current) return;

    try {
      mapInstance.current = new google.maps.Map(mapNode, {
        center: { lat: 11.0168, lng: 76.9558 },
        zoom: 12,
        disableDefaultUI: true,
        styles:[{ featureType: "all", elementType: "labels.text.fill", stylers: [{ color: "#333333" }] }]
      });

      directionsService.current = new google.maps.DirectionsService();
      directionsRenderer.current = new google.maps.DirectionsRenderer({
        map: mapInstance.current,
        polylineOptions: { strokeColor: "#C81E38", strokeWeight: 6, strokeOpacity: 0.95 },
        suppressMarkers: true,
        preserveViewport: true
      });
      setMapReady(true);
    } catch (e) {
      console.error("Map Initialization Error:", e);
      setMapReady(false);
    }

    return () => {
      mapInstance.current = null;
      directionsRenderer.current = null;
      setMapReady(false);
    };
  }, [googleLoaded, mapNode]);

  const pickupMarker = useRef<any>(null);
  const dropMarker = useRef<any>(null);
  const routeBoundsRef = useRef<any>(null);
  const lastVisibleMapBottomRef = useRef<number | null>(null);
  const mapCameraFrameRef = useRef<number | null>(null);
  const mapCameraSettleTimerRef = useRef<number | null>(null);

  const clearMapMarkers = () => {
    if (pickupMarker.current) {
      pickupMarker.current.setMap(null);
      pickupMarker.current = null;
    }
    if (dropMarker.current) {
      dropMarker.current.setMap(null);
      dropMarker.current = null;
    }
  };

  const getVisibleMapPadding = () => {
    const mapElement = mapNode;
    const sheetElement = sheetRef.current;
    if (!mapElement || !sheetElement) return null;

    const mapRect = mapElement.getBoundingClientRect();
    const sheetRect = sheetElement.getBoundingClientRect();
    const visibleBottom = Math.min(mapRect.bottom, sheetRect.top);
    const coveredBottom = Math.max(0, mapRect.bottom - visibleBottom);

    return {
      visibleBottom,
      padding: {
        top: Math.max(80, mapRect.top + 24),
        right: 24,
        bottom: coveredBottom + 24,
        left: 24,
      },
    };
  };

  const scheduleMapCameraAdjustment = useCallback((fitRoute = false) => {
    if (!isMobileScreen || !mapInstance.current) return;
    if (mapCameraFrameRef.current !== null) return;

    mapCameraFrameRef.current = window.requestAnimationFrame(() => {
      mapCameraFrameRef.current = null;
      const visibleMap = getVisibleMapPadding();
      if (!visibleMap || !mapInstance.current) return;

      if (stepRef.current === 2 && fitRoute) {
        if (keyboardVisibleRef.current || !mapNode || !sheetRef.current) return;
        const mapRect = mapNode.getBoundingClientRect();
        const sheetRect = sheetRef.current.getBoundingClientRect();
        const viewport = window.visualViewport;
        const visibleTop = Math.max(mapRect.top, viewport?.offsetTop || 0);
        const visibleBottom = Math.min(mapRect.bottom, sheetRect.top, (viewport?.offsetTop || 0) + (viewport?.height || window.innerHeight));
        const availableHeight = visibleBottom - visibleTop;
        if (availableHeight < 120) return;

        const selected = selectedMapLocationsRef.current;
        const valid = (place?: PlaceData) => place && Number.isFinite(place.lat) && Number.isFinite(place.lng)
          ? { lat: place.lat, lng: place.lng } : null;
        const pickup = valid(selected.pickup) || pickupMarker.current?.getPosition?.();
        const drop = valid(selected.drop) || dropMarker.current?.getPosition?.();
        if (!pickup && !drop) return;

        if (pickup && drop && availableHeight >= 180) {
          const bounds = new google.maps.LatLngBounds();
          bounds.extend(pickup);
          bounds.extend(drop);
          const routeBounds = routeBoundsRef.current;
          if (routeBounds?.getNorthEast && routeBounds?.getSouthWest) {
            const routeNE = routeBounds.getNorthEast();
            const routeSW = routeBounds.getSouthWest();
            const selectedNE = bounds.getNorthEast();
            const selectedSW = bounds.getSouthWest();
            const selectedLatSpan = selectedNE.lat() - selectedSW.lat();
            const selectedLngSpan = selectedNE.lng() - selectedSW.lng();
            if (routeNE.lat() - routeSW.lat() <= selectedLatSpan * 2.5 + 0.5 &&
                routeNE.lng() - routeSW.lng() <= selectedLngSpan * 2.5 + 0.5) {
              bounds.union(routeBounds);
            }
          }
          mapInstance.current.fitBounds(bounds, {
            top: Math.max(20, visibleTop - mapRect.top + 20),
            right: 24,
            bottom: Math.max(20, mapRect.bottom - visibleBottom + 20),
            left: 24,
          });
        } else {
          mapInstance.current.setCenter(pickup || drop);
          mapInstance.current.setZoom(pickup && drop ? 13 : 15);
          mapInstance.current.panBy(0, Math.round((mapRect.bottom - visibleBottom - (visibleTop - mapRect.top)) / 2));
        }
        lastVisibleMapBottomRef.current = visibleBottom;
        return;
      }

      const previousBottom = lastVisibleMapBottomRef.current;
      lastVisibleMapBottomRef.current = visibleMap.visibleBottom;

      if (fitRoute && routeBoundsRef.current) {
        mapInstance.current.fitBounds(routeBoundsRef.current, visibleMap.padding);
        return;
      }

      if (previousBottom !== null) {
        const visibleBottomDelta = visibleMap.visibleBottom - previousBottom;
        if (Math.abs(visibleBottomDelta) > 1) {
          mapInstance.current.panBy(0, -visibleBottomDelta / 2);
        }
      }
    });
  }, [isMobileScreen, mapNode]);

  const scheduleSettledMapCameraAdjustment = useCallback(() => {
    if (mapCameraSettleTimerRef.current !== null) {
      window.clearTimeout(mapCameraSettleTimerRef.current);
    }
    mapCameraSettleTimerRef.current = window.setTimeout(() => {
      mapCameraSettleTimerRef.current = null;
      scheduleMapCameraAdjustment(true);
    }, 340);
  }, [scheduleMapCameraAdjustment]);

  const updateMapRoute = useCallback((originStr: string, destinationStr: string, pickupData?: PlaceData, dropData?: PlaceData) => {
    if (!googleLoaded || !originStr || !directionsRenderer.current) return;

    // Clear previous marker if any
    clearMapMarkers();
    routeBoundsRef.current = null;

    const hasPickupCoords = typeof pickupData?.lat === 'number' && typeof pickupData?.lng === 'number';
    const hasDropCoords = typeof dropData?.lat === 'number' && typeof dropData?.lng === 'number';

    if (formData.tripType === TripTypeRental || !destinationStr) {
      // For local or single point, just center and mark
      const renderPickupMarker = (position: any | { lat: number; lng: number }) => {
        if (mapInstance.current) {
          mapInstance.current.setCenter(position);
          mapInstance.current.setZoom(15);
          
          if (pickupMarker.current) {
            pickupMarker.current.setMap(null);
          }
          pickupMarker.current = new google.maps.Marker({
            position,
            map: mapInstance.current,
            title: 'Pickup Location',
            icon: createMapPinIcon(PICKUP_MAP_PIN_URL),
            zIndex: 1000,
            animation: (window as any).google.maps.Animation.DROP
          });
          
          // Clear any existing route
          if (directionsRenderer.current) {
            directionsRenderer.current.setDirections({ routes: [] });
          }

          // Shift center up on mobile so it is not hidden below the bottom sheet
          const isMobile = window.innerWidth < 768;
          if (isMobile) {
            setTimeout(() => {
              if (mapInstance.current) {
                mapInstance.current.panBy(0, Math.floor(window.innerHeight * 0.18));
              }
            }, 150);
          }
        }
      };

      if (hasPickupCoords) {
        renderPickupMarker({ lat: pickupData!.lat, lng: pickupData!.lng });
      } else {
        const geocoder = new google.maps.Geocoder();
        geocoder.geocode({ address: originStr }, (results: any, status: string) => {
          if (status === 'OK' && results[0] && mapInstance.current) {
            renderPickupMarker(results[0].geometry.location);
          }
        });
      }
      return;
    }

    // Normal routing
    clearMapMarkers();

    const origin = hasPickupCoords ? { lat: pickupData!.lat, lng: pickupData!.lng } : originStr;
    const destination = hasDropCoords ? { lat: dropData!.lat, lng: dropData!.lng } : destinationStr;

    directionsService.current.route(
      { origin, destination, travelMode: google.maps.TravelMode.DRIVING },
      (result: any, status: string) => {
        if (status === 'OK') {
          directionsRenderer.current.setDirections(result);
          setMapError(null);
          routeBoundsRef.current = result.routes?.[0]?.bounds || null;

          const routeLeg = result.routes?.[0]?.legs?.[0];
          const pickupPosition = hasPickupCoords
            ? { lat: pickupData!.lat, lng: pickupData!.lng }
            : routeLeg?.start_location;
          const dropPosition = hasDropCoords
            ? { lat: dropData!.lat, lng: dropData!.lng }
            : routeLeg?.end_location;

          if (mapInstance.current && pickupPosition && dropPosition) {
            pickupMarker.current = new google.maps.Marker({
              position: pickupPosition,
              map: mapInstance.current,
              title: 'Pickup Location',
              icon: createMapPinIcon(PICKUP_MAP_PIN_URL),
              zIndex: 1000,
            });
            dropMarker.current = new google.maps.Marker({
              position: dropPosition,
              map: mapInstance.current,
              title: 'Drop Location',
              icon: createMapPinIcon(DROP_MAP_PIN_URL),
              zIndex: 1000,
            });
          }

          if (mapInstance.current && result.routes && result.routes[0]) {
            if (isMobileScreen) {
              scheduleMapCameraAdjustment(true);
            } else {
              mapInstance.current.fitBounds(result.routes[0].bounds, 40);
            }
          }
        } else {
          setMapError("Route update failed.");
        }
      }
    );
  }, [googleLoaded, formData.tripType, isMobileScreen, scheduleMapCameraAdjustment]);

  useEffect(() => {
    if (!googleLoaded) return;

    // Clear any previous route error when input changes so the map remains clear and visible
    setMapError(null);

    const timer = setTimeout(() => {
      if (mapInstance.current) {
        // Handle map container size updates gracefully
        google.maps.event.trigger(mapInstance.current, 'resize');

        if (formData.pickup && (formData.tripType === TripTypeRental || formData.drop)) {
          updateMapRoute(formData.pickup, formData.drop, formData.pickupData, formData.dropData);
        } else {
          routeBoundsRef.current = null;
          mapInstance.current.setCenter({ lat: 11.0168, lng: 76.9558 });
          mapInstance.current.setZoom(12);
          if (directionsRenderer.current) {
            directionsRenderer.current.setDirections({ routes: [] });
          }
          clearMapMarkers();
        }
      }
    }, 800); // 800ms debounce to prevent constant routing updates while typing

    return () => clearTimeout(timer);
  }, [formData.pickup, formData.drop, formData.tripType, googleLoaded, updateMapRoute, mapReady]);

  const fareRequestRef = useRef(0);
  const calculateFare = useCallback(async (originStr: string, destinationStr: string, vehicle: VehicleType, tripType: TripType, pickupData?: PlaceData, dropData?: PlaceData) => {
    const requestId = ++fareRequestRef.current;
    // Step 4: check hill station using coordinates when available to avoid geocoding
    const isHill = await checkIsHillStation(
      originStr,
      (pickupData && typeof pickupData.lat === 'number' && typeof pickupData.lng === 'number')
        ? { lat: pickupData.lat, lng: pickupData.lng }
        : undefined
    );
    if (requestId !== fareRequestRef.current) return;
    
    if (tripType === TripTypeRental) {
      if (!formData.localPackage) {
        setFormData(prev => ({
          ...prev,
          isHillStation: isHill,
          distance: '',
          rawDistance: 0,
          estimatedFare: '',
          fareBreakdown: undefined
        }));
        return;
      }
      const pkg = LOCAL_PACKAGES.find(p => p.id === formData.localPackage);
      if (!pkg) return;
      const fareInfo = calculateFareDetails(0, vehicle, TripTypeRental, formData.localPackage, 1, 0, isHill);
      
      // Format distance as "1Hr/10kms"
      const pkgDisplay = pkg.label.replace(/\s/g, '').replace('/', '/').replace('Km', 'kms');
      
      setFormData(prev => ({
        ...prev,
        isHillStation: isHill,
        distance: pkgDisplay,
        rawDistance: 0,
        estimatedFare: fareInfo.displayTotal,
        fareBreakdown: { ...fareInfo.breakdown, total: fareInfo.total }
      }));
      return;
    }

    if (!originStr || !destinationStr || !(window as any).google?.maps) return;

    const hasPickupCoords = typeof pickupData?.lat === 'number' && typeof pickupData?.lng === 'number';
    const hasDropCoords = typeof dropData?.lat === 'number' && typeof dropData?.lng === 'number';

    const origin = hasPickupCoords ? { lat: pickupData!.lat, lng: pickupData!.lng } : originStr;
    const destination = hasDropCoords ? { lat: dropData!.lat, lng: dropData!.lng } : destinationStr;

    try {
      // Step 8: Use Google Directions Route distance as primary source
      const directionsServiceInstance = new google.maps.DirectionsService();
      const result = await new Promise<any>((resolve, reject) => {
        directionsServiceInstance.route(
          { origin, destination, travelMode: google.maps.TravelMode.DRIVING },
          (res: any, status: string) => {
            if (status === 'OK' && res) resolve(res);
            else reject(status);
          }
        );
      }).catch(() => null);

      if (requestId !== fareRequestRef.current) return;
      if (result && result.routes && result.routes[0] && result.routes[0].legs && result.routes[0].legs[0]) {
        const leg = result.routes[0].legs[0];
        const distanceText = leg.distance.text;
        const distanceValue = leg.distance.value / 1000;
        
        const dayCount = parseInt(formData.numberOfDays || '1', 10) || 1;
        const waitHrs = parseInt(formData.waitingHours || '0', 10) || 0;
        const effectiveTripType = tripType === TripType.ROUND_TRIP && distanceValue < 100
          ? TripType.LOCAL
          : tripType;
        const fareInfo = calculateFareDetails(distanceValue, vehicle, effectiveTripType, undefined, dayCount, waitHrs, isHill);

        setFormData(prev => ({
          ...prev,
          tripType: effectiveTripType,
          isHillStation: isHill,
          distance: effectiveTripType === TripType.ROUND_TRIP ? `${(distanceValue * 2).toFixed(1)} km` : distanceText,
          rawDistance: distanceValue,
          estimatedFare: fareInfo.displayTotal,
          fareBreakdown: { ...fareInfo.breakdown, total: fareInfo.total }
        }));
        return;
      }
    } catch (err) {
      console.warn("Directions Route distance lookup failed, falling back to Distance Matrix:", err);
    }

    // Step 3: Coordinate-Based Distance Matrix fallback
    const matrixService = new google.maps.DistanceMatrixService();
    matrixService.getDistanceMatrix(
      {
        origins: [origin],
        destinations: [destination],
        travelMode: google.maps.TravelMode.DRIVING,
        unitSystem: google.maps.UnitSystem.METRIC,
      },
      (response: any, status: string) => {
        if (requestId !== fareRequestRef.current) return;
        if (status === 'OK' && response?.rows[0]?.elements[0]?.status === 'OK') {
          const distanceText = response.rows[0].elements[0].distance.text;
          const distanceValue = response.rows[0].elements[0].distance.value / 1000;
          const dayCount = parseInt(formData.numberOfDays || '1', 10) || 1;
          const waitHrs = parseInt(formData.waitingHours || '0', 10) || 0;
          const effectiveTripType = tripType === TripType.ROUND_TRIP && distanceValue < 100
            ? TripType.LOCAL
            : tripType;
          const fareInfo = calculateFareDetails(distanceValue, vehicle, effectiveTripType, undefined, dayCount, waitHrs, isHill);

          setFormData(prev => ({
            ...prev,
            tripType: effectiveTripType,
            isHillStation: isHill,
            distance: effectiveTripType === TripType.ROUND_TRIP ? `${(distanceValue * 2).toFixed(1)} km` : distanceText,
            rawDistance: distanceValue,
            estimatedFare: fareInfo.displayTotal,
            fareBreakdown: { ...fareInfo.breakdown, total: fareInfo.total }
          }));
        }
      }
    );
  }, [formData.localPackage, formData.vehicleType, formData.numberOfDays, formData.waitingHours, formData.pickupData, formData.dropData]); 

  useEffect(() => {
    const runCalculation = async () => {
      if (formData.tripType === TripTypeRental) {
        await calculateFare(formData.pickup, '', formData.vehicleType, formData.tripType, formData.pickupData);
      } else if (formData.pickup && formData.drop) {
        await calculateFare(formData.pickup, formData.drop, formData.vehicleType, formData.tripType, formData.pickupData, formData.dropData);
      } else {
        // An incomplete route invalidates any Directions response still in flight.
        fareRequestRef.current += 1;
      }
    };
    runCalculation();
  }, [formData.pickup, formData.drop, formData.pickupData, formData.dropData, formData.vehicleType, formData.tripType, formData.localPackage, formData.numberOfDays, formData.waitingHours, googleLoaded, calculateFare]);


  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    if (name === 'date') manualDateRef.current = true;
    if (name === 'time') manualTimeRef.current = true;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const selectedLocalPackage = LOCAL_PACKAGES.find(pkg => pkg.id === formData.localPackage) || LOCAL_PACKAGES[0];
  const selectedLocalPackageHours = Number(selectedLocalPackage.id.match(/^(\d+)hr/)?.[1]) || 1;
  const setLocalPackageHours = (hours: number) => {
    const packageOption = LOCAL_PACKAGES[hours - 1];
    if (!packageOption) return;
    setFormData(prev => ({ ...prev, localPackage: packageOption.id }));
  };

  const getDateTimeRequiredValidationError = () => {
    if (serverTimeStatus === 'loading') return 'Official IST time is still loading. Please wait and try again.';
    if (serverTimeStatus !== 'ready' || !authoritativeClockRef.current) {
      return serverTimeError || 'Official IST time is unavailable. Please retry before continuing.';
    }
    if (!formData.date || !formData.time) return 'Please select a pickup date and time.';
    return '';
  };

  const handleNextStep = () => {
    const p = pickupRef.current?.value || formData.pickup;
    const d = dropRef.current?.value || formData.drop;

    const isRental = formData.tripType === TripTypeRental;
    if (isRental && !formData.localPackage) {
      localizedAlert("Please select a local package.");
      return;
    }
    if (!p || (!d && !isRental)) {
      localizedAlert(isRental ? "Please enter pickup location." : "Please enter pickup and destination.");
      return;
    }

    const nextDrop = isRental ? '' : d;
    setFormData(prev => ({
      ...prev,
      pickup: p,
      drop: nextDrop,
      pickupData: prev.pickupData?.address === p ? prev.pickupData : undefined,
      dropData: !isRental && prev.dropData?.address === d ? prev.dropData : undefined,
    }));
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Coordinates improve hill-station and route accuracy, but are not needed
    // to display the next step. Resolve manual addresses after the click paints.
    const geocode = (address: string): Promise<PlaceData | undefined> => {
      if (!(window as any).google?.maps?.Geocoder) return Promise.resolve(undefined);
      return new Promise(resolve => {
        new google.maps.Geocoder().geocode({ address }, (results: any, status: string) => {
          const place = status === 'OK' ? results?.[0] : null;
          resolve(place ? {
            address,
            placeId: place.place_id,
            lat: place.geometry.location.lat(),
            lng: place.geometry.location.lng(),
          } : undefined);
        });
      });
    };
    const missingPickup = formData.pickupData?.address !== p;
    const missingDrop = !isRental && formData.dropData?.address !== d;
    if (missingPickup || missingDrop) {
      window.setTimeout(() => {
        void Promise.all([
          missingPickup ? geocode(p) : Promise.resolve(undefined),
          missingDrop ? geocode(d) : Promise.resolve(undefined),
        ]).then(([pickupData, dropData]) => {
          if (!pickupData && !dropData) return;
          setFormData(prev => {
            if (prev.pickup !== p || prev.drop !== nextDrop) return prev;
            return {
              ...prev,
              pickupData: pickupData || prev.pickupData,
              dropData: dropData || prev.dropData,
            };
          });
        });
      }, 0);
    }
  };

  const formDataRef = useRef(formData);
  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  // Abandoned Lead Capture Logic
  const leadSentRef = useRef(false);
  const submittedRef = useRef(false);
  const exitSnapshotRef = useRef<BookingDetails | null>(null);
  useEffect(() => {
    submittedRef.current = submitted;
  }, [submitted]);

  const handleAbandonment = useCallback(() => {
    const currentFormData = exitSnapshotRef.current || formDataRef.current;
    const currentSubmitted = submittedRef.current;
    const currentStep = stepRef.current;

    // Only send if we have basic info, not submitted, not currently submitting, and haven't sent yet
    if (
      !currentSubmitted && 
      !isSubmittingRef.current && 
      !leadSentRef.current && 
      currentFormData.phone && 
      currentFormData.phone.length === 10 && 
      (currentFormData.pickup || currentFormData.drop)
    ) {
      const bookingData = {
        ...currentFormData,
        leadId: sessionLeadId.current,
        isLead: true,
        estimatedFare: currentFormData.estimatedFare || (currentStep >= 2 ? 'Abandoned at Vehicle/Summary Select' : 'Abandoned Lead (Step 1)')
      };
      
      // ⚠️ Mark as sent synchronously BEFORE async calls to prevent duplicate triggers
      leadSentRef.current = true;
      
      // Reserve a new ID for the next form; retries of this snapshot keep the
      // same Lead ID, which the server uses for idempotency.
      try { sessionStorage.setItem(LEAD_ID_KEY, newLeadId()); } catch { /* Storage may be disabled. */ }
      // The existing keepalive request saves to Sheets before sending Brevo.
      // Do not wait for a device-access preflight during page unload.
      void sendBookingEmail(bookingData);
      return true;
    }
    return false;
  }, []);

  const startNextLead = useCallback(() => {
    sessionLeadId.current = savedLeadId();
    leadSentRef.current = false;
    exitSnapshotRef.current = null;
    formDataRef.current = { ...formDataRef.current, leadId: sessionLeadId.current };
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        exitSnapshotRef.current = { ...formDataRef.current };
      } else exitSnapshotRef.current = null;
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && leadSentRef.current && !submittedRef.current) startNextLead();
    };

    // A hidden tab may return. pagehide (or beforeunload) confirms departure.
    window.addEventListener('pagehide', handleAbandonment);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('pagehide', handleAbandonment);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [handleAbandonment, startNextLead]);

  const bookingPath = useLocation().pathname;
  useEffect(() => () => {
    // StrictMode also cleans up effects; require an actual route change.
    if (window.location.pathname !== bookingPath) handleAbandonment();
  }, [bookingPath, handleAbandonment]);

  // Keep pristine pages eligible for the browser back/forward cache. Once a
  // user has entered enough booking data for abandoned-lead capture, retain
  // the desktop beforeunload fallback without affecting the normal page path.
  useEffect(() => {
    const hasLeadData = formData.phone.length === 10 && Boolean(formData.pickup || formData.drop);
    if (!hasLeadData) return;

    window.addEventListener('beforeunload', handleAbandonment);
    return () => window.removeEventListener('beforeunload', handleAbandonment);
  }, [formData.phone, formData.pickup, formData.drop, handleAbandonment]);

  const bookingIdRef = useRef<string | null>(null);

  const openBookingWhatsAppFallback = useCallback((booking: BookingDetails, statusMessage: string) => {
    const bookingId = booking.leadId || 'Not specified';
    if (whatsappFallbackBookingRef.current === bookingId) return;
    whatsappFallbackBookingRef.current = bookingId;

    const tripDetails = booking.tripType === TripTypeRental
      ? `*Package:* ${booking.localPackage || 'Not specified'}\n*Drop:* ${booking.drop || 'Not specified'}`
      : `*Drop:* ${booking.drop || 'Not specified'}${booking.tripType === TripType.ROUND_TRIP ? `\n*Days:* ${booking.numberOfDays || '1'}` : ''}`;
    const dateTime = (booking.date || booking.time)
      ? `${booking.date || 'Not specified'} at ${booking.time ? formatTime12Hour(booking.time) : 'Not specified'}`
      : 'Not specified';
    const message =
      `*NEW BOOKING REQUEST*\n` +
      `*Booking Status:* ${statusMessage}\n` +
      `*Booking ID:* ${bookingId}\n` +
      `*Customer:* Web Booking\n` +
      `*Phone:* ${booking.phone}\n` +
      `*Pickup:* ${booking.pickup}\n` +
      `${tripDetails}\n` +
      `*Date/Time:* ${dateTime}\n` +
      `*Vehicle:* ${booking.vehicleType || 'Not specified'}\n` +
      `*Estimated Fare:* ${booking.estimatedFare || 'Not specified'}`;
    const whatsappUrl = new URL('https://wa.me/919488834020');
    whatsappUrl.searchParams.set('text', message);
    const url = whatsappUrl.toString();
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (!opened) setWhatsappFallback({ url, message: 'Booking failed? Send details via WhatsApp.' });
  }, []);

  const verifyBookingStatus = useCallback(async (bookingId: string) => {
    const retryDelays = [0, 500, 1000];

    for (const delay of retryDelays) {
      if (delay > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, delay));
      }

      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 2500);
      const statusResponse = await fetch(`/api/booking-status?bookingId=${encodeURIComponent(bookingId)}`, {
        cache: 'no-store', signal: controller.signal,
      }).catch(() => null);
      const status = statusResponse?.ok ? await statusResponse.json().catch(() => null) : null;
      window.clearTimeout(timeout);
      if (status?.found === true) return true;
    }

    return false;
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isSubmittingRef.current) return;
    const phone = formData.phone.trim();
    const phoneRegex = /^[6-9]\d{9}$/;

    if (!phoneRegex.test(phone)) {
      localizedAlert("Please enter a valid 10-digit Indian phone number.");
      return;
    }

    const dateTimeError = getDateTimeRequiredValidationError();
    if (dateTimeError) {
      localizedAlert(dateTimeError);
      return;
    }

    setLoading(true);
    setWhatsappFallback(null);
    isSubmittingRef.current = true;
    leadSentRef.current = true; // Prevent abandonment lead during/after this process

    try {
      const access = await ensureDeviceAccess();
      if (access === 'blocked') {
        isSubmittingRef.current = false;
        window.location.reload();
        return;
      }
      const bookingId = bookingIdRef.current || crypto.randomUUID();
      bookingIdRef.current = bookingId;
      const result = await sendBookingEmail({ ...formData, leadId: bookingId });
      
      if (typeof result !== 'boolean' && result.persisted) {
        submittedRef.current = true;
        try { sessionStorage.setItem(LEAD_ID_KEY, newLeadId()); } catch { /* Storage may be disabled. */ }
        navigate('/booking-confirmed', { replace: true, state: { booking: { ...formData, leadId: bookingId }, emailAccepted: result.emailAccepted } });
        if (result.bookingId === bookingId) window.setTimeout(() => void trackSuccessfulBookingConversion(bookingId, { phone: formData.phone, email: formData.email }), 0);
      } else if (typeof result !== 'boolean' && result.status === 403) {
        isSubmittingRef.current = false;
        window.location.reload();
      } else if (typeof result !== 'boolean' && result.status === 503) {
        isSubmittingRef.current = false;
        localizedAlert('Booking could not be saved right now. Please retry your booking.');
      } else if (typeof result !== 'boolean' && result.uncertain) {
        const verifiedBookingId = result.bookingId || bookingId;
        const bookingVerified = await verifyBookingStatus(verifiedBookingId);
        if (bookingVerified) {
          submittedRef.current = true;
          try { sessionStorage.setItem(LEAD_ID_KEY, newLeadId()); } catch { /* Storage may be disabled. */ }
          navigate('/booking-confirmed', { replace: true, state: { booking: { ...formData, leadId: bookingId }, emailAccepted: false } });
          if (verifiedBookingId === bookingId) window.setTimeout(() => void trackSuccessfulBookingConversion(bookingId, { phone: formData.phone, email: formData.email }), 0);
        } else {
          isSubmittingRef.current = false;
          const fallbackBooking = { ...formData, leadId: bookingId };
          openBookingWhatsAppFallback(fallbackBooking, 'Booking status unconfirmed');
          localizedAlert('We could not verify this booking yet. Your booking ID remains unchanged. Please contact us or use WhatsApp to share the booking details.');
        }
      } else {
        isSubmittingRef.current = false;
        leadSentRef.current = true;
        openBookingWhatsAppFallback({ ...formData, leadId: bookingId }, 'Booking persistence failed');
        localizedAlert(typeof result !== 'boolean' && result.error
          ? result.error
          : "Booking failed. Please try again.");
      }
    } catch (err) {
      console.error(err);
      isSubmittingRef.current = false;
      leadSentRef.current = true;
      openBookingWhatsAppFallback({ ...formData, leadId: bookingIdRef.current || undefined }, 'Booking persistence failed');
      localizedAlert("Error sending booking. Check console.");
    } finally {
      setLoading(false);
    }
  };
const handleWhatsAppConfirm = () => {
  const tripDetails = formData.tripType === TripTypeRental
    ? `*Package:* ${LOCAL_PACKAGES.find(p => p.id === formData.localPackage)?.label}`
    : `*Drop:* ${formData.drop}${formData.tripType === TripType.ROUND_TRIP ? `%0A*Days:* ${formData.numberOfDays}` : ''}`;

  const dateTimeStr = (formData.date || formData.time)
    ? `*Date/Time:* ${formData.date || 'Not specified'} at ${formData.time ? formatTime12Hour(formData.time) : 'Not specified'}`
    : '*Date/Time:* Not specified';

  const message =
    `*NEW BOOKING CONFIRMATION*` +
    `%0A*Trip Type:* ${formData.tripType}` +
    `%0A*Phone:* ${formData.phone}` +
    `%0A*Pickup:* ${formData.pickup}` +
    `%0A${tripDetails}` +
    `%0A${dateTimeStr}` +
    `%0A*Vehicle:* ${formData.vehicleType}` +
    `%0A*Estimated Fare:* ${formData.estimatedFare}`;

  window.open(`https://wa.me/919488834020?text=${message}`, '_blank');
};

  const isMapActive = forceMapActive || !!(
    !submitted &&
    formData.pickup && (
      formData.tripType === TripTypeRental ||
      formData.tripType === TripType.ONE_WAY ||
      formData.tripType === TripType.ROUND_TRIP ||
      formData.drop
    )
  );
  const isMobileSummary = isMapActive && isMobileScreen;
  const isTripSummaryMobile = isMapActive && isMobileScreen && step === 4;

  const ensurePhoneInputVisible = useCallback(() => {
    const input = phoneInputRef.current;
    const scrollContainer = input?.closest<HTMLElement>('.app-scroll');
    if (!input || !scrollContainer) return;

    const visible = scrollContainer.getBoundingClientRect();
    const inputRect = (input.closest('.phone-number-field') || input).getBoundingClientRect();
    const bottomOverlap = inputRect.bottom + 8 - visible.bottom;
    const topOverlap = visible.top + 8 - inputRect.top;
    const scrollDelta = bottomOverlap > 0
      ? bottomOverlap
      : topOverlap > 0
        ? -topOverlap
        : 0;

    if (scrollDelta !== 0) {
      scrollContainer.scrollTop += scrollDelta;
    }
  }, []);

  useEffect(() => {
    if (!isMobileScreen || !isMapActive || step !== 2) {
      keyboardVisibleRef.current = false;
      layoutViewportHeightRef.current = Math.max(window.innerHeight, window.visualViewport?.height || 0);
      layoutViewportWidthRef.current = window.innerWidth;
      setIsKeyboardVisible(false);
      setKeyboardViewport(null);
      return;
    }

    const viewport = window.visualViewport;
    layoutViewportHeightRef.current = Math.max(layoutViewportHeightRef.current || 0, window.innerHeight, document.documentElement.clientHeight, viewport?.height || 0);
    layoutViewportWidthRef.current = window.innerWidth;

    const updateKeyboardViewport = () => {
      const layoutHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
      if (layoutViewportWidthRef.current !== window.innerWidth) {
        layoutViewportWidthRef.current = window.innerWidth;
        layoutViewportHeightRef.current = layoutHeight;
      }
      const focused = phoneInputRef.current === document.activeElement;
      const visibleHeight = viewport?.height || window.innerHeight;
      const baselineHeight = layoutViewportHeightRef.current || layoutHeight;
      const keyboardOpen = focused && (baselineHeight - visibleHeight > 120 || (!viewport && keyboardVisibleRef.current));
      if (!focused && !keyboardOpen) layoutViewportHeightRef.current = layoutHeight;
      keyboardVisibleRef.current = keyboardOpen;
      setIsKeyboardVisible(keyboardOpen);
      setKeyboardViewport(keyboardOpen ? { height: visibleHeight, offsetTop: viewport?.offsetTop || 0 } : null);

      if (keyboardViewportFrameRef.current !== null) {
        window.cancelAnimationFrame(keyboardViewportFrameRef.current);
      }
      if (keyboardOpen) {
        keyboardViewportFrameRef.current = window.requestAnimationFrame(() => {
          keyboardViewportFrameRef.current = window.requestAnimationFrame(() => {
            keyboardViewportFrameRef.current = null;
            ensurePhoneInputVisible();
          });
        });
      }
    };

    updateKeyboardViewport();
    viewport?.addEventListener('resize', updateKeyboardViewport);
    viewport?.addEventListener('scroll', updateKeyboardViewport);
    window.addEventListener('resize', updateKeyboardViewport);
    window.addEventListener('orientationchange', updateKeyboardViewport);

    return () => {
      viewport?.removeEventListener('resize', updateKeyboardViewport);
      viewport?.removeEventListener('scroll', updateKeyboardViewport);
      window.removeEventListener('resize', updateKeyboardViewport);
      window.removeEventListener('orientationchange', updateKeyboardViewport);
      if (keyboardViewportFrameRef.current !== null) {
        window.cancelAnimationFrame(keyboardViewportFrameRef.current);
        keyboardViewportFrameRef.current = null;
      }
    };
  }, [ensurePhoneInputVisible, isMapActive, isMobileScreen, step]);

  useLayoutEffect(() => {
    if (!isMobileScreen || !isMapActive || step !== 2 || !isKeyboardVisible) return;
    const frame = window.requestAnimationFrame(ensurePhoneInputVisible);
    return () => window.cancelAnimationFrame(frame);
  }, [ensurePhoneInputVisible, isKeyboardVisible, isMapActive, isMobileScreen, keyboardViewport?.height, keyboardViewport?.offsetTop, step]);

  useEffect(() => {
    if (isMapActive) {
      loadGoogleMaps().catch(() => setMapError('Map could not be loaded.'));
    }
  }, [isMapActive, loadGoogleMaps]);

  const openLocationSearch = useCallback((type: 'pickup' | 'drop') => {
    loadGoogleMaps().catch(() => setMapError('Location search could not be loaded.'));
    setMobileSearchType(type);
  }, [loadGoogleMaps]);

  useEffect(() => {
    onMapActiveChange?.(isMapActive);

    const checkAndToggleClass = () => {
      const isMobile = window.innerWidth < 768;
      if (isMobile && isMapActive) {
        document.documentElement.classList.add('map-is-active');
      } else {
        document.documentElement.classList.remove('map-is-active');
      }
    };

    checkAndToggleClass();
    window.addEventListener('resize', checkAndToggleClass);

    return () => {
      document.documentElement.classList.remove('map-is-active');
      window.removeEventListener('resize', checkAndToggleClass);
    };
  }, [isMapActive, onMapActiveChange]);

  useEffect(() => {
    setSheetPosition(isMobileScreen && isMapActive && (step === 3 || step === 4) ? 'expanded' : 'half');
  }, [step, isMapActive, isMobileScreen]);

  useEffect(() => {
    if (!isMobileScreen || !isMapActive) return;
    scheduleSettledMapCameraAdjustment();
  }, [isMapActive, isMobileScreen, isKeyboardVisible, scheduleSettledMapCameraAdjustment, sheetPosition, step]);

  useEffect(() => {
    if (!isMobileScreen || !isMapActive || step !== 2) return;
    const adjustAfterResize = () => {
      if (!keyboardVisibleRef.current) scheduleSettledMapCameraAdjustment();
    };
    window.addEventListener('resize', adjustAfterResize);
    window.addEventListener('orientationchange', adjustAfterResize);
    window.visualViewport?.addEventListener('resize', adjustAfterResize);
    return () => {
      window.removeEventListener('resize', adjustAfterResize);
      window.removeEventListener('orientationchange', adjustAfterResize);
      window.visualViewport?.removeEventListener('resize', adjustAfterResize);
    };
  }, [isMapActive, isMobileScreen, scheduleSettledMapCameraAdjustment, step]);

  const compactPhoneKeyboard = isMobileScreen && step === 2 && isKeyboardVisible && (keyboardViewport?.height || 0) < 320;

  if (submitted) {
    return (
      <div className="text-center max-w-sm mx-auto animate-fade-in">
        <div className="w-20 h-20 bg-green-500/10 rounded-full flex items-center justify-center text-green-500 mx-auto mb-6 relative">
          <CheckCircle2 size={40} />
        </div>
        <h2 className="text-2xl font-black text-slate-900  mb-2 uppercase tracking-tight">Booking Sent!</h2>
        <p className="text-[11px] text-slate-500 font-bold mb-8 uppercase tracking-widest leading-relaxed">driver will call you shortly.</p>

        {/* WhatsApp Confirm Button */}
        <button 
          onClick={handleWhatsAppConfirm} 
          className="w-full bg-[#25D366] text-white font-black py-4 rounded-2xl flex items-center justify-center gap-3 shadow-lg text-[10px] uppercase tracking-widest active:scale-95 transition-all mb-3 cursor-pointer"
        >
          <MessageCircle size={20} /> WhatsApp support
        </button>

        {/* Book Another Ride Button */}
        <button 
          type="button"   // important to prevent accidental form submission
          onClick={() => {
            const verifiedPhone = formData.phone;
            setSubmitted(false);      // go back to the form
            setStep(1);               // start from step 1
            manualDateRef.current = false;
            manualTimeRef.current = false;
            setFormData({             // reset all fields
              phone: verifiedPhone,
              pickup: '',
              drop: '',
              date: indiaToday,
              time: '',
              numberOfDays: '1',
              waitingHours: '0',
              vehicleType: VehicleType.MINI,
              tripType: TripType.LOCAL,
              localPackage: '8hr80km',
              distance: '',
              rawDistance: 0,
              estimatedFare: '',
            });

            // Re-initialize map/autocomplete after a short delay
            setTimeout(() => {
              if (pickupRef.current) pickupRef.current.value = '';
              if (dropRef.current) dropRef.current.value = '';
              
              // Clear directions if any
              if (directionsRenderer.current) {
                directionsRenderer.current.setDirections({ routes: [] });
              }

              // Reset map center and zoom
              if (mapInstance.current) {
                mapInstance.current.setCenter({ lat: 11.0168, lng: 76.9558 });
                mapInstance.current.setZoom(12);
              }

              // ✅ Reload page
              window.location.reload();
            }, 50);
          }} 
          className="w-full text-[10px] font-bold text-slate-900  uppercase border border-slate-300  rounded-2xl py-4 hover:bg-slate-100  transition-all cursor-pointer"
        >
          Book Another Ride
        </button>
      </div>
    );
  }

  return (
    <div className={`booking-form-root
      transition-all duration-500 relative
      ${isMapActive 
        ? 'fixed inset-0 w-full max-w-full overflow-hidden md:relative md:w-full md:max-w-3xl md:min-h-[500px] pointer-events-auto bg-slate-50  md:bg-white  md:p-5 md:rounded-[2.5rem] shadow-none md:shadow-2xl md:border md:border-slate-100  mx-auto flex flex-col md:flex-row gap-5 z-[80]' 
        : 'w-full max-w-lg min-[600px]:max-w-sm bg-transparent min-[600px]:bg-white  border-none min-[600px]:border min-[600px]:border-slate-105  shadow-none min-[600px]:shadow-2xl p-0 min-[600px]:p-5 pb-0 min-[600px]:pb-6 rounded-none min-[600px]:rounded-3xl mx-auto'
      }
    `} style={isMapActive && isMobileScreen && step === 2 && isKeyboardVisible ? { backgroundColor: '#fff' } : undefined}>
      {isMapActive && (
        <div className="booking-form-map fixed inset-0 md:relative md:w-[45%] md:h-[460px] md:rounded-[2rem] overflow-hidden border-none md:border md:border-slate-100  shadow-none md:shadow-inner z-0 pointer-events-auto" style={isMobileScreen && step === 2 && isKeyboardVisible ? { visibility: 'hidden' } : undefined}>
          <div ref={setMapNode} className="w-full h-full" />
          {mapError && (
            <div className="absolute top-[calc(env(safe-area-inset-top,16px)+190px)] md:top-auto md:bottom-2 left-4 right-4 md:left-2 md:right-2 bg-rose-50/95  border border-rose-200  p-1.5 px-2.5 rounded-xl flex items-center gap-2 shadow-md animate-in fade-in slide-in-from-bottom-1 z-10">
              <AlertTriangle size={12} className="text-[#C81E38] shrink-0" />
              <span className="text-[9px] text-rose-800  font-bold uppercase tracking-wider">{mapError}</span>
            </div>
          )}
        </div>
      )}

      {isMapActive && (
        <button
          type="button"
          onClick={() => {
            // Capture lead immediately before we clear or reset anything!
            if (handleAbandonment()) startNextLead();

            if (onMapBack) {
              onMapBack();
              return;
            }
            
            // Fall back to home screen by resetting locations and step
            setFormData(prev => ({ 
              ...prev, 
              leadId: sessionLeadId.current,
              pickup: '', 
              drop: '', 
              distance: '', 
              estimatedFare: '' 
            }));
            setStep(1);
          }}
          className="booking-form-back md:hidden fixed top-[calc(env(safe-area-inset-top,0px)+12px)] left-3 z-[90] w-11 h-11 p-0 bg-white/95 rounded-full shadow-xl border border-slate-200 flex items-center justify-center active:scale-95 transition-all pointer-events-auto"
          style={isMobileScreen && step === 2 && isKeyboardVisible && keyboardViewport ? { top: `calc(${keyboardViewport.offsetTop}px + env(safe-area-inset-top, 0px) + 12px)` } : undefined}
          title="Back"
        >
          <ArrowLeft size={18} className="text-slate-700  stroke-[3px]" />
        </button>
      )}

      {isMapActive && (
        <div className="fixed right-3 top-[calc(env(safe-area-inset-top,0px)+12px)] z-[90] md:hidden" style={isMobileScreen && step === 2 && isKeyboardVisible && keyboardViewport ? { top: `calc(${keyboardViewport.offsetTop}px + env(safe-area-inset-top, 0px) + 12px)` } : undefined}>
          <LanguageSwitch className="h-11 px-2 text-[10px] shadow-sm" />
        </div>
      )}

      <div 
        ref={sheetRef}
        onPointerDown={handleSheetPointerDown}
        onPointerMove={handleSheetPointerMove}
        onPointerUp={handleSheetPointerUp}
        onPointerCancel={handleSheetPointerCancel}
        className={`booking-form-sheet
          ${isSheetDragging ? 'transition-none touch-none' : !isSheetExpanded ? 'transition-all duration-300 ease-in-out touch-none' : 'transition-all duration-300 ease-in-out [touch-action:pan-y]'}
          ${isMapActive 
            ? `fixed bottom-0 left-0 right-0 z-30 box-border w-full max-w-none bg-white/95  backdrop-blur-md border-t border-slate-100  flex flex-col gap-2.5 md:relative md:bottom-auto md:left-auto md:right-auto md:z-auto md:bg-transparent  md:backdrop-blur-none md:p-0 md:rounded-none md:shadow-none md:border-t-0 md:h-[460px] md:max-h-[460px] md:flex md:flex-col md:flex-1 md:pr-1 pointer-events-auto
               ${isSheetExpanded 
                 ? `shadow-[0_-15px_30px_rgba(0,0,0,0.15)] p-4 ${isKeyboardVisible ? 'pb-2' : 'pb-[calc(env(safe-area-inset-bottom,16px)+16px)]'} rounded-t-[2rem] box-border ${sheetPosition === 'expanded' || isKeyboardVisible ? `${isTripSummaryMobile && !isKeyboardVisible ? 'h-auto max-h-[85dvh]' : 'h-[85dvh] max-h-[calc(100dvh-env(safe-area-inset-top,0px))]'} md:h-[460px] md:max-h-[460px]` : 'h-[62dvh] max-h-[calc(100dvh-env(safe-area-inset-top,0px))] md:h-[460px] md:max-h-[460px]'} md:shadow-none md:p-0 md:rounded-none`
                 : 'shadow-[0_-5px_15px_rgba(0,0,0,0.08)] min-h-[calc(76px+env(safe-area-inset-bottom,0px))] max-h-none p-3 pt-3 pb-[calc(env(safe-area-inset-bottom,16px)+12px)] rounded-t-2xl md:h-[460px] md:max-h-[460px] md:shadow-none md:p-0 md:rounded-none overflow-visible cursor-pointer'
               }` 
            : 'w-full flex flex-col gap-3.5'
          }
        `}
        onClick={(e) => {
          if (suppressSheetClick.current) {
            suppressSheetClick.current = false;
            return;
          }
          if (isMapActive && !isSheetExpanded && !isKeyboardVisible) {
            setSheetPosition('half');
          }
        }}
        style={isMobileScreen && step === 2 && isKeyboardVisible && keyboardViewport ? {
          top: `${keyboardViewport.offsetTop}px`,
          bottom: 'auto',
          height: `${keyboardViewport.height}px`,
          maxHeight: `${keyboardViewport.height}px`,
          transform: 'none',
          paddingTop: `calc(env(safe-area-inset-top, 0px) + ${compactPhoneKeyboard ? 50 : 56}px)`,
          paddingBottom: compactPhoneKeyboard ? '4px' : '8px',
          gap: compactPhoneKeyboard ? '4px' : undefined,
          overflow: 'hidden',
          transition: 'none',
          backgroundColor: '#fff',
        } : undefined}
      >
        {isMapActive && (
          <div 
            data-sheet-drag-surface="handle"
            className="w-full flex flex-col items-center py-0.5 cursor-pointer md:hidden group touch-none"
          >
            <div className="w-12 h-1 bg-slate-300  rounded-full group-hover:bg-slate-400  transition-colors" />
          </div>
        )}

        {step === 1 && !isMapActive && (
          <div className="flex flex-col text-left space-y-2 mb-3 select-none px-1 min-[600px]:hidden">
            {/* Display Headings */}
            <div className="space-y-1">
              <h1 className={`text-3xl font-extrabold text-slate-900 leading-[1.1] tracking-tight ${language === 'ta' ? 'max-md:text-[clamp(15px,4.65vw,21px)] max-md:font-semibold max-md:leading-[33px] max-md:tracking-[-0.01em]' : ''}`}>
                {language === 'ta' && <span translate="no" className="md:hidden">டாக்ஸி வேண்டுமா?<br />அருகிலேயே பதிவு செய்யுங்கள்</span>}
                <span className={language === 'ta' ? 'hidden md:inline' : undefined}>Need a Ride? Book a Taxi Nearby</span>
              </h1>
            </div>
          </div>
        )}

        {isMapActive && !isSheetExpanded ? (
          <div data-sheet-android-drag-surface="collapsed" className="flex items-center justify-between mt-1 md:hidden animate-fade-in w-full">
            <div className="flex items-center gap-2 min-w-0">
              <div className="min-w-0">
                <p className="text-[10px] font-black text-slate-900  uppercase tracking-tight truncate">
                  Booking in Progress...
                </p>
                <p className="text-[8.5px] font-medium text-slate-500 uppercase tracking-wider truncate">
                  {formData.pickup ? `From: ${formData.pickup.split(',')[0]}` : 'Set locations'}
                </p>
              </div>
            </div>
            <button
              onClick={(e) => {
                if (suppressSheetClick.current) {
                  suppressSheetClick.current = false;
                  return;
                }
                e.stopPropagation();
                setSheetPosition('half');
              }}
              className="bg-[#C81E38] text-white text-[9px] font-black uppercase tracking-widest px-3 py-1.5 rounded-xl shadow-md flex items-center gap-2 hover:bg-[#A9182F] active:scale-95 transition-all"
            >
              <span>Book</span>
              <ChevronUp size={15} className="stroke-[4px]" />
            </button>
          </div>
        ) : (
          <div
            data-sheet-android-drag-surface="header"
            className={`justify-between items-center text-left mb-1 ${isMapActive && isMobileScreen ? 'min-h-[44px] pr-1' : ''} ${isMapActive && !isSheetExpanded ? 'hidden md:flex' : 'flex'} ${step === 1 && !isMapActive ? 'hidden min-[600px]:flex' : 'flex'} ${isMapActive && isAndroidBrowser ? 'touch-none' : ''}`}
            style={compactPhoneKeyboard ? { minHeight: '24px', marginBottom: 0 } : undefined}
          >
            <h3 className={`${isMapActive && isMobileScreen ? 'min-w-0 flex-1 truncate text-left text-[14px] font-bold leading-5 tracking-tight pr-2' : 'text-left text-md tracking-tight font-black'} text-slate-900 uppercase`}>
              {step === 1 ? 'Enter Locations' : step === 2 ? 'Enter Mobile' : step === 3 ? 'Select Vehicle' : 'Trip Summary'}
            </h3>
            <div className="flex gap-1.5">
              <div className={`h-1.5 w-4 rounded-full transition-all duration-300 ${step === 1 ? 'w-8 bg-[#C81E38]' : 'bg-slate-200 '}`} />
              <div className={`h-1.5 w-4 rounded-full transition-all duration-300 ${step === 2 ? 'w-8 bg-[#C81E38]' : 'bg-slate-200 '}`} />
              <div className={`h-1.5 w-4 rounded-full transition-all duration-300 ${step === 3 ? 'w-8 bg-[#C81E38]' : 'bg-slate-200 '}`} />
              <div className={`h-1.5 w-4 rounded-full transition-all duration-300 ${step === 4 ? 'w-8 bg-[#C81E38]' : 'bg-slate-200 '}`} />
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className={`
          ${isMapActive ? 'flex-1 flex flex-col min-h-0 justify-between gap-2.5 md:flex md:flex-col md:h-full md:space-y-0' : 'space-y-3.5'}
          ${isMapActive && !isSheetExpanded ? 'hidden md:flex' : ''}
        `}>
        {/* Step 2: Phone Number Verification / App Access */}
        {step === 2 && (
          <div className={`${isMapActive ? 'flex-1 flex flex-col min-h-0 justify-between' : 'space-y-4 py-3'} animate-fade-in flex flex-col items-stretch`}>
            {/* Scrollable Body */}
            <div className={`${isMapActive ? `flex-1 min-h-0 overflow-y-auto space-y-4 app-scroll ${isMobileScreen && isKeyboardVisible ? `px-1 ${compactPhoneKeyboard ? 'pb-1' : 'pb-3'}` : 'pr-1 pb-6'}` : 'space-y-4'}`}>
              <button 
                type="button"
                onClick={() => {
                  setStep(1);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`${isMapActive && isMobileScreen
                  ? 'px-3.5 py-2 bg-white text-slate-700 text-[10px] border border-slate-200 shadow-none rounded-xl mb-1 mt-1'
                  : 'px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] border border-slate-200 shadow-sm rounded-xl mb-2 mt-2'
                } font-black uppercase tracking-widest transition-all flex items-center gap-1.5 self-start`}
              >
                <ArrowLeft size={14} className="stroke-[3px]" />
                <span>Change Locations</span>
              </button>

              {/* Show Date, Time, Duration card here on mobile & desktop */}
              <div className={`${isMapActive && isMobileScreen
                ? 'bg-white border border-slate-200 rounded-2xl p-2.5 grid grid-cols-2 gap-2.5 shadow-none my-2'
                : 'bg-slate-50 border border-slate-200/60 rounded-2xl p-2.5 px-3.5 flex items-center divide-x divide-slate-200/80 shadow-sm gap-0.5 my-2'
              } animate-fade-in text-left`}>
                  {/* Date Column */}
                  <div className={`${isMapActive && isMobileScreen ? 'p-2 rounded-xl bg-slate-50 border border-slate-100' : 'flex-1 pr-3'} flex items-center gap-1.5 min-w-0`}>
                    <div className="flex-1 min-w-0">
                      <span className="block text-[8px] font-black text-slate-400  uppercase tracking-widest mb-0.5 truncate">Date</span>
                      <input
                        type="date"
                        name="date"
                        value={formData.date}
                        onChange={handleChange}
                        className="w-full bg-transparent border-none p-0 focus:ring-0 text-[11px] sm:text-xs font-bold outline-none  cursor-pointer min-w-0"
                      />
                    </div>
                  </div>

                  {/* Time Column */}
                  <div className={`${isMapActive && isMobileScreen ? 'p-2 rounded-xl bg-slate-50 border border-slate-100' : 'flex-1 px-3'} flex items-center gap-1.5 min-w-0 ${formData.tripType === TripType.ROUND_TRIP ? 'pr-3' : ''}`}>
                    <div className="flex-1 min-w-0">
                      <span className="block text-[8px] font-black text-slate-400  uppercase tracking-widest mb-0.5 truncate">Time</span>
                      <select
                        name="time"
                        value={formData.time}
                        onChange={handleChange}
                        aria-label="Booking time in IST"
                        className="w-full bg-transparent border-none p-0 focus:ring-0 text-[11px] sm:text-xs font-bold outline-none appearance-none cursor-pointer min-w-0"
                      >
                        <option value="" disabled>Select time</option>
                        {IST_TIME_OPTIONS.map(option => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Duration (Round Trip only) */}
                  {formData.tripType === TripType.ROUND_TRIP && (
                    <div className={`${isMapActive && isMobileScreen ? 'col-span-2 p-2 rounded-xl bg-slate-50 border border-slate-100' : 'flex-1 pl-3'} flex items-center gap-1.5 min-w-0`}>
                      <Clock size={13} className="text-[#C81E38] shrink-0" />
                      <div className="flex-1 min-w-0">
                        <span className="block text-[8px] font-black text-slate-400  uppercase tracking-widest mb-0.5 truncate">Duration</span>
                        <select
                          name="numberOfDays"
                          value={formData.numberOfDays}
                          onChange={handleChange}
                          className="w-full bg-transparent border-none p-0 focus:ring-0 text-[11px] sm:text-xs font-bold outline-none  appearance-none cursor-pointer min-w-0"
                        >
                          {[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(n => (
                            <option key={n} value={n.toString()}>
                              {n === 1 ? 'Same Day' : `${n} Days`}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {serverTimeStatus === 'error' && (
                  <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] font-semibold text-rose-800">
                    <span>{serverTimeError}</span>
                    <button
                      type="button"
                      onClick={() => void syncAuthoritativeTime()}
                      className="shrink-0 font-black uppercase tracking-wider text-[#C81E38]"
                    >
                      Retry
                    </button>
                  </div>
                )}

              <div className={`${isMapActive && isMobileScreen
                ? 'w-full min-h-[64px] bg-white border border-slate-200 focus-within:border-[#C81E38] focus-within:ring-4 focus-within:ring-[#C81E38]/10 rounded-2xl p-3 flex items-center gap-3 transition-all shadow-none'
                : 'w-full bg-[#C81E38]/5 border-2 border-[#C81E38] focus-within:ring-4 focus-within:ring-[#C81E38]/20 rounded-xl p-2.5 px-3.5 flex items-center gap-3 transition-all shadow-md shadow-[#C81E38]/5'
              } phone-number-field relative ${isMapActive && isMobileScreen && isKeyboardVisible ? 'overflow-visible' : 'overflow-hidden'} text-left mt-2`}>
                <span className={`flex h-8 w-[42px] shrink-0 items-center justify-center text-[13px] font-semibold leading-none select-none border-r pr-2 ${isMapActive && isMobileScreen ? 'text-slate-700 border-slate-200' : 'text-[#C81E38] border-[#C81E38]/20'}`}>
                  +91
                </span>
                <div className="flex min-w-0 flex-1 flex-col justify-center">
                  <span className={`block text-[8px] font-black uppercase tracking-widest mb-0.5 ${isMapActive && isMobileScreen ? 'text-slate-500' : 'text-[#C81E38]'}`}>Mobile Number</span>
                  <input
                    ref={phoneInputRef}
                    type="tel"
                    inputMode="numeric"
                    placeholder="10-digit number"
                    value={formData.phone}
                    onFocus={(e) => {
                      if (!isMobileScreen || !isMapActive) return;
                      if (!window.visualViewport) {
                        keyboardVisibleRef.current = true;
                        setIsKeyboardVisible(true);
                        setKeyboardViewport({ height: window.innerHeight, offsetTop: 0 });
                      }
                      window.requestAnimationFrame(ensurePhoneInputVisible);
                    }}
                    onBlur={() => {
                      keyboardVisibleRef.current = false;
                      setIsKeyboardVisible(false);
                      setKeyboardViewport(null);
                    }}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/\D/g, "");
                      const sliced = cleaned.slice(0, 10);
                      setFormData(prev => ({ ...prev, phone: sliced }));
                      if (sliced.length === 10) {
                        e.target.blur();
                      }
                    }}
                    className={`w-full min-w-0 bg-transparent border-none p-0 focus:ring-0 font-black outline-none text-slate-900 ${isMapActive && isMobileScreen ? 'h-8 text-base leading-6 placeholder-slate-400 scroll-mb-24' : 'text-xs placeholder-[#C81E38]/40'}`}
                    maxLength={10}
                    autoComplete="tel-national"
                    enterKeyHint="done"
                    autoFocus
                  />
                </div>
              </div>
            </div>

            {/* Sticky Footer */}
            <div data-sheet-android-drag-surface="footer" className={`${isMapActive ? 'shrink-0 pt-3 border-t border-slate-100  bg-white/95  md:bg-transparent' : ''} ${isMapActive && isAndroidBrowser ? 'touch-none' : ''}`} style={compactPhoneKeyboard ? { paddingTop: 4 } : undefined}>
              <button
                type="button"
                onClick={() => {
                  const phone = formData.phone.trim();
                  const phoneRegex = /^[6-9]\d{9}$/;
                  if (!phoneRegex.test(phone)) {
                    localizedAlert("Please enter a valid 10-digit Indian mobile number.");
                    return;
                  }
                  const dateTimeError = getDateTimeRequiredValidationError();
                  if (dateTimeError) {
                    localizedAlert(dateTimeError);
                    return;
                  }
                  setStep(3);
                }}
                className="w-full bg-[#C81E38] hover:bg-[#A9182F] text-white font-bold py-4 rounded-2xl shadow-lg shadow-[#C81E38]/20 uppercase tracking-widest text-xs active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                Let’s Choose a Vehicle <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Step 1 */}
        {step === 1 && (
          <div className={`${isMapActive ? 'flex-1 flex flex-col min-h-0 justify-between' : 'space-y-3.5'} animate-fade-in`}>
            {/* Scrollable Body */}
            <div className={`${isMapActive ? 'flex-1 overflow-y-auto pr-1 space-y-3.5 app-scroll pb-2' : 'space-y-3.5'}`}>
          {/* Trip Type Category Selector */}
          <div className="flex gap-2.5 flex-wrap pb-1 animate-fade-in select-none">
            {[
              { id: 'local', label: 'Book Ride' },
              { id: 'rental', label: 'Rental' },
              { id: 'outstation', label: 'Outstation' }
            ].map((cat) => {
              const isActive = 
                (cat.id === 'local' && formData.tripType === TripType.LOCAL) ||
                (cat.id === 'outstation' && (formData.tripType === TripType.ONE_WAY || formData.tripType === TripType.ROUND_TRIP)) ||
                (cat.id === 'rental' && formData.tripType === TripTypeRental);
              
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    if (!isActive && handleAbandonment()) startNextLead();
                    let newTripType = TripType.LOCAL;
                    if (cat.id === 'outstation') {
                      newTripType = TripType.ONE_WAY;
                    } else if (cat.id === 'rental') {
                      newTripType = TripTypeRental;
                    }
                    setFormData(prev => ({ 
                      ...prev, 
                      leadId: sessionLeadId.current,
                      tripType: newTripType, 
                      estimatedFare: '', 
                      distance: '',
                      localPackage: newTripType === TripTypeRental ? LOCAL_PACKAGES[0].id : ''
                    }));
                  }}
                  className={`
                    px-5 py-2.5 rounded-full text-[11px] font-black uppercase tracking-wider transition-all duration-200 cursor-pointer shadow-sm border
                    ${isActive 
                      ? 'bg-brand-yellow text-white border-transparent shadow-brand-yellow/10' 
                      : 'bg-white  text-slate-700  border-slate-200/80 '}
                  `}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

  
          {/* Outstation Type Sub-selector (One Way vs Round Trip Toggle Switch) */}
          {(formData.tripType === TripType.ONE_WAY || formData.tripType === TripType.ROUND_TRIP) && (
            <div className="relative flex bg-slate-100  p-1.5 rounded-xl border border-slate-200/40  gap-1 select-none">
              {[
                { id: TripType.ONE_WAY, label: 'One Way (Drop)' },
                { id: TripType.ROUND_TRIP, label: 'Round Trip' }
              ].map((subType) => {
                const isSelected = formData.tripType === subType.id;
                return (
                  <button
                    key={subType.id}
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, tripType: subType.id, estimatedFare: '', distance: '' }))}
                    className={`
                      relative flex-1 flex items-center justify-center py-2 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-colors duration-200 z-10
                      ${isSelected 
                        ? 'text-slate-800  font-black' 
                        : 'text-slate-400 hover:text-slate-600 '}
                    `}
                  >
                    {isSelected && (
                      <React.Suspense fallback={<div className="absolute inset-0 bg-white rounded-lg shadow-sm border border-slate-200/20" />}>
                        <OutstationSelectionIndicator />
                      </React.Suspense>
                    )}
                    <span className="relative z-10">{subType.label}</span>
                  </button>
                );
              })}
            </div>
          )}



          {/* Unified App-Style Route Selector Card */}
          <div className="relative flex flex-col gap-4 animate-fade-in select-none">
            {formData.tripType !== TripTypeRental && (
              <span aria-hidden="true" className="pointer-events-none absolute left-[27px] top-8 bottom-8 z-10 w-px bg-black" />
            )}
            {/* Pickup Location Card */}
            <div 
              onClick={() => openLocationSearch('pickup')}
              className="relative flex min-h-[64px] cursor-pointer items-center gap-4 rounded-2xl border-0 bg-[#F4F4F4] px-4 py-3 shadow-none transition-all"
            >
              <span aria-hidden="true" className="relative z-20 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#171717]"><span className="h-[7px] w-[7px] rounded-full bg-white" /></span>
              <div className="flex-1 min-w-0 text-left">
                <div className={`line-clamp-2 break-words whitespace-normal text-left text-[14px] font-normal leading-snug ${formData.pickup ? 'text-[#525252]' : 'text-[#525252]'}`}>
                  {formData.pickup ? <span translate="no">{formData.pickup}</span> : "Enter Pickup Location"}
                </div>
              </div>
              
              <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                {locatingPickup && (
                  <div className="w-5 h-5 border-2 border-brand-yellow border-t-transparent rounded-full animate-spin" />
                )}
                {!locatingPickup && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDesktopUseGPS();
                    }}
                    className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full bg-[#C81E38] text-white transition-all hover:bg-[#A9182F] active:scale-90"
                    title="Use current GPS location"
                  >
                    <Locate size={13} className="stroke-[3px]" />
                  </button>
                )}
                {formData.pickup && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFormData(prev => ({ ...prev, pickup: '', pickupData: undefined }));
                      if (pickupRef.current) pickupRef.current.value = '';
                    }}
                    className="w-7 h-7 bg-slate-200/60  text-slate-500 rounded-full flex items-center justify-center transition-all cursor-pointer"
                  >
                    <X size={12} className="stroke-[3px]" />
                  </button>
                )}
              </div>
            </div>

            {gpsErrorPickup && (
              <div className="mt-2 p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-800 text-[11px] font-semibold">
                <AlertTriangle size={14} className="shrink-0 text-[#C81E38]" />
                <span>{gpsErrorPickup}</span>
              </div>
            )}

            {formData.tripType !== TripTypeRental && (
              /* Destination Card */
              <div 
                onClick={() => openLocationSearch('drop')}
                className="relative flex min-h-[64px] cursor-pointer items-center gap-4 rounded-2xl border-0 bg-[#F4F4F4] px-4 py-3 shadow-none transition-all"
              >
                <span aria-hidden="true" className="relative z-20 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[2px] bg-[#171717]"><span className="h-[7px] w-[7px] bg-white" /></span>
                <div className="flex-1 min-w-0 text-left">
                  <div className="line-clamp-2 break-words whitespace-normal text-left text-[14px] font-normal leading-snug text-[#525252]">
                    {formData.drop ? <span translate="no">{formData.drop}</span> : "Enter Destination"}
                  </div>
                </div>
                {formData.drop && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFormData(prev => ({ ...prev, drop: '' }));
                      if (dropRef.current) dropRef.current.value = '';
                    }}
                    className="w-7 h-7 bg-slate-200/60  text-slate-500 rounded-full flex items-center justify-center transition-all cursor-pointer"
                  >
                    <X size={12} className="stroke-[3px]" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Rental Local Package Slider */}
          {formData.tripType === TripTypeRental && (
            <div className="overflow-visible rounded-2xl border border-[#E5E7EB] bg-white px-3 py-2.5">
              <span className="block text-[10px] font-medium uppercase tracking-wide text-slate-600">Local Package</span>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="Decrease rental package duration"
                  disabled={selectedLocalPackageHours <= 1}
                  onClick={() => setLocalPackageHours(selectedLocalPackageHours - 1)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full p-1 disabled:cursor-not-allowed"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F3F4F6] text-black disabled:text-slate-300">
                    <Minus size={18} strokeWidth={2.5} className={selectedLocalPackageHours <= 1 ? 'text-slate-400' : 'text-black'} />
                  </span>
                </button>
                <div className="min-w-0 flex-1 text-center">
                  <div className="text-[20px] font-bold leading-6 text-black">
                    {selectedLocalPackageHours} {language === 'ta' ? 'மணி' : selectedLocalPackageHours === 1 ? 'Hour' : 'Hours'}
                  </div>
                  <div className="text-[11px] font-medium leading-4 text-slate-500">
                    {selectedLocalPackageHours * 10} {language === 'ta' ? 'கி.மீ. சேர்க்கப்பட்டுள்ளது' : 'km included'}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Increase rental package duration"
                  disabled={selectedLocalPackageHours >= 12}
                  onClick={() => setLocalPackageHours(selectedLocalPackageHours + 1)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full p-1 disabled:cursor-not-allowed"
                >
                  <span className={`flex h-9 w-9 items-center justify-center rounded-full ${selectedLocalPackageHours >= 12 ? 'bg-[#F3F4F6] text-slate-400' : 'bg-[#C81035] text-white'}`}>
                    <Plus size={18} strokeWidth={2.5} />
                  </span>
                </button>
              </div>
              <div className="mt-1 min-h-[44px] overflow-visible px-0.5">
                <input
                  type="range"
                  min="1"
                  max="12"
                  step="1"
                  value={selectedLocalPackageHours}
                  onChange={(e) => setLocalPackageHours(Number(e.target.value))}
                  onPointerDown={(e) => e.stopPropagation()}
                  aria-label="Rental package duration in hours"
                  className="rental-package-range h-11 w-full cursor-pointer touch-pan-x appearance-none overflow-visible bg-transparent"
                  style={{ '--range-progress': `${((selectedLocalPackageHours - 1) / 11) * 100}%` } as React.CSSProperties}
                />
              </div>
              <div className="-mt-1 grid grid-cols-12 px-0.5 text-[10px] leading-4">
                {LOCAL_PACKAGES.map((pkg, index) => {
                  const hour = index + 1;
                  const isSelected = hour === selectedLocalPackageHours;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setLocalPackageHours(hour)}
                      className={`flex min-w-0 flex-col items-center gap-1 ${isSelected ? 'text-[#C81035]' : 'text-slate-400'}`}
                      aria-label={`${hour} hour rental package`}
                    >
                      <span className={`h-1.5 w-px ${isSelected ? 'bg-[#C81035]' : 'bg-[#D1D5DB]'}`} />
                      <span>{hour}</span>
                    </button>
                  );
                })}
              </div>
              <style>{`
                .rental-package-range { --range-progress: 0%; }
                .rental-package-range::-webkit-slider-runnable-track {
                  height: 7px;
                  border-radius: 9999px;
                  background: linear-gradient(to right, #C81035 0 var(--range-progress), #E5E7EB var(--range-progress) 100%);
                }
                .rental-package-range::-moz-range-track {
                  height: 7px;
                  border-radius: 9999px;
                  background: #E5E7EB;
                }
                .rental-package-range::-moz-range-progress {
                  height: 7px;
                  border-radius: 9999px;
                  background: #C81035;
                }
                .rental-package-range::-webkit-slider-thumb {
                  width: 24px;
                  height: 24px;
                  margin-top: -8.5px;
                  border: 2px solid #C81035;
                  border-radius: 9999px;
                  background: #FFFFFF;
                  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.18);
                  -webkit-appearance: none;
                }
                .rental-package-range::-moz-range-thumb {
                  width: 24px;
                  height: 24px;
                  border: 2px solid #C81035;
                  border-radius: 9999px;
                  background: #FFFFFF;
                  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.18);
                }
              `}</style>
            </div>
          )}

          {/* Compact Unified Date, Time & Duration Card */}
          <style>{`
            input[type="date"]::-webkit-calendar-picker-indicator,
            input[type="time"]::-webkit-calendar-picker-indicator {
              background: transparent;
              display: none !important;
              -webkit-appearance: none;
            }
          `}</style>

          <div
            data-sheet-drag-surface="blank"
            aria-hidden="true"
            className="md:hidden h-24 shrink-0 touch-none"
          />

            </div>

            {/* Sticky Footer */}
            <div data-sheet-android-drag-surface="footer" className={`${isMapActive ? 'pt-3 border-t border-slate-100  bg-white/95  md:bg-transparent' : ''} ${isMapActive && isAndroidBrowser ? 'touch-none' : ''}`}>
              <button 
                type="button" 
                id="btn-next-step"
                onClick={handleNextStep} 
                className="w-full bg-[#C81E38] hover:bg-[#A9182F] text-white font-bold py-4 rounded-2xl shadow-lg shadow-[#C81E38]/20 uppercase tracking-widest text-xs active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                Continue <ArrowRight size={18} />
              </button>
            </div>
          </div>
        )}

        {/* Step 3 */}
        {step === 3 && (
          <div className={`${isMapActive ? 'flex-1 flex flex-col min-h-0 justify-between gap-1' : 'space-y-3.5'} animate-fade-in`}>
          <div className="flex justify-between items-center px-1">
            <button 
              type="button"
              onClick={() => {
                setStep(2);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center gap-1.5 text-[#C81E38] hover:bg-slate-50  p-1.5 -ml-1 rounded-lg transition-all"
            >
              <ArrowLeft size={16} />
              <span className="text-[10px] font-black uppercase tracking-widest">Back</span>
            </button>
            <span className="text-[9px] font-black text-slate-400  uppercase tracking-widest">Scroll to Select Vehicle</span>
          </div>

          <div className={`${isMapActive ? 'flex-1 overflow-y-auto pr-1 app-scroll pb-2 min-h-0' : 'relative group'}`}>
            <div className={`${isMapActive ? 'space-y-1.5' : 'space-y-1.5 max-h-[350px] overflow-y-auto pr-1 app-scroll'}`}>
            {VEHICLE_CONFIG.map((v) => {
              return (
                <button
                  key={v.type}
                  type="button"
                  onClick={() => {
                    const distanceVal = formData.rawDistance || 0;
                    const isTripValid = formData.tripType === TripType.LOCAL || distanceVal > 0;
                    const dayCount = parseInt(formData.numberOfDays || '1', 10) || 1;
                    const waitHrs = parseInt(formData.waitingHours || '0', 10) || 0;
                    const fareInfo = calculateFareDetails(distanceVal, v.type, formData.tripType, formData.localPackage, dayCount, waitHrs, formData.isHillStation);
                    
                    setFormData(prev => ({ 
                      ...prev, 
                      vehicleType: v.type,
                      estimatedFare: isTripValid ? fareInfo.displayTotal : '',
                      fareBreakdown: isTripValid ? { ...fareInfo.breakdown, total: fareInfo.total } : undefined
                    }));
                  }}
                  style={isMapActive && isMobileScreen && v.type !== VehicleType.CUSTOM ? { minHeight: '112px', height: '112px', maxHeight: '112px' } : undefined}
                  className={`
                    w-full flex items-center gap-3 rounded-2xl border-2 transition-all text-left overflow-hidden
                    ${isMapActive && isMobileScreen
                      ? v.type === VehicleType.CUSTOM ? 'p-3.5' : 'min-h-[112px] h-[112px] max-h-[112px] p-3.5'
                      : 'p-6'}
                    ${formData.vehicleType === v.type 
                      ? 'border-[#C81E38] bg-[#C81E38]/5 '
                      : 'border-slate-50  bg-white '}
                  `}
                >
                  {v.type === VehicleType.CUSTOM ? (
                    <div className="flex-1 min-w-0 text-left overflow-hidden">
                      <span className="text-sm font-bold text-slate-900 uppercase block truncate leading-tight">
                        {v.label}
                      </span>
                      <span className="text-xs text-slate-600 font-medium leading-tight">
                        {v.description}
                      </span>
                    </div>
                  ) : (
                    <>
                  {/* Vehicle Image */}
                  {v.image ? (
                    <div
                      className={`${isMapActive && isMobileScreen ? 'w-[150px] h-20' : 'w-30 h-14'} flex items-center justify-center shrink-0`}
                      style={isMapActive && isMobileScreen ? { width: '150px', height: '80px' } : undefined}
                    >
                      <img
                        src={v.image}
                        alt={v.label}
                        width="160"
                        height="80"
                        loading="eager"
                        decoding="async"
                        className="w-full h-auto object-contain rounded-lg"
                        style={isMapActive && isMobileScreen ? { width: '100%', height: 'auto', maxWidth: 'none', maxHeight: 'none' } : undefined}
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  ) : (
                    <div
                      className={`${isMapActive && isMobileScreen ? 'w-[150px] h-20' : 'w-30 h-14'} flex items-center justify-center bg-slate-100  rounded-lg shrink-0`}
                      style={isMapActive && isMobileScreen ? { width: '150px', height: '80px' } : undefined}
                    >
                      <Car size={24} className="text-slate-400" />
                    </div>
                  )}

                  {/* Vehicle Info */}
                  <div className="flex-1 min-w-0 text-left overflow-hidden">
                    <span className="text-sm font-bold text-slate-900 uppercase block truncate leading-tight">
                      {v.label}
                    </span>
                    <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                      <User size={14} strokeWidth={1.8} className="shrink-0" />
                      <span className="truncate leading-tight">{v.passengerLabel}</span>
                    </div>
                  </div>
                    </>
                  )}
                </button>
              );
            })}
            </div>
          </div>

          {/* Sticky Footer */}
          <div data-sheet-android-drag-surface="footer" className={`${isMapActive ? 'pt-3 border-t border-slate-100  bg-white/95  md:bg-transparent' : ''} flex gap-3 ${isMapActive && isAndroidBrowser ? 'touch-none' : ''}`}>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="p-4 bg-slate-50  text-slate-400 rounded-xl border border-slate-100  active:scale-95 transition-all"
            >
              <ArrowLeft size={20} />
            </button>
            <button
              type="button"
              disabled={loading}
              className="flex-1 bg-[#C81E38] hover:bg-[#A9182F] text-white font-bold py-4 rounded-2xl shadow-lg shadow-[#C81E38]/20 uppercase tracking-widest text-xs active:scale-95 transition-all"
              onClick={() => {
                if (!formData.vehicleType) {
                  localizedAlert("Please select a vehicle.");
                  return;
                }
                setStep(4);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              Confirm Selection
            </button>
          </div>
        </div>
      )}

           {/* Step 4: Summary */}
        {step === 4 && (
          <div className={`${isMapActive ? (isTripSummaryMobile ? 'flex flex-col min-h-0 justify-start' : 'flex-1 flex flex-col min-h-0 justify-between') : 'space-y-4'} animate-fade-in`}>
            {/* Scrollable Body */}
            <div className={`${isMapActive
              ? `${isTripSummaryMobile ? 'flex-none max-h-[calc(85dvh-150px)] overflow-y-auto pr-1 space-y-1.5 app-scroll pb-2' : isMobileScreen ? 'flex-1 min-h-0 overflow-y-auto pr-1 space-y-2.5 app-scroll pb-14' : 'flex-1 overflow-y-auto pr-1 space-y-2.5 app-scroll pb-2'}`
              : 'space-y-4'
            }`}>
        <div className={`transition-all
          ${isMobileSummary
            ? 'bg-white border-0 rounded-none p-0 space-y-2'
            : 'bg-slate-50 border border-slate-100 shadow-sm rounded-[2rem] p-5 space-y-4'
          }
        `}>
          <div className={isMobileSummary ? 'space-y-0' : 'space-y-3'}>
            <div className="flex gap-3">
              <div className={`flex flex-col items-center shrink-0
                ${isMobileSummary 
                  ? 'w-4 h-[76px] gap-1 py-1' 
                  : 'w-10 h-10 gap-1.5 py-1'
                }
              `}>
                <div className={`rounded-full border-2 border-[#C81E38]
                  ${isMobileSummary ? 'w-2 h-2' : 'w-2 h-2'}
                `} />
                <div className={`w-px flex-1 ${isMobileSummary ? 'bg-[#C81E38]/30' : 'bg-slate-200'}`} />
                <div className={`rounded-full bg-[#C81E38]
                  ${isMobileSummary ? 'w-2 h-2' : 'w-2 h-2'}
                `} />
              </div>
              <div className={`flex-1 pt-0.5 min-w-0
                ${isMobileSummary ? 'space-y-0' : 'space-y-4'}
              `}>
                <div className={isMobileSummary ? 'pb-3 border-b border-slate-100' : ''}>
                  <span className={`${isMobileSummary ? 'text-[10px] font-medium text-slate-600' : 'text-[8px] font-black text-slate-400'} uppercase tracking-widest block mb-0.5`}>Pickup</span>
                  <p translate="no" className={`${isMobileSummary ? 'text-[12px] font-medium leading-[1.4] break-words' : 'text-[10px] font-bold leading-snug'} text-slate-900`}>{formData.pickup}</p>
                </div>
                <div className={isMobileSummary ? 'pt-3' : ''}>
                  <span className={`${isMobileSummary ? 'text-[10px] font-medium text-slate-600' : 'text-[8px] font-black text-slate-400'} uppercase tracking-widest block mb-0.5`}>Destination</span>
                  <p translate={formData.tripType === TripTypeRental ? undefined : 'no'} className={`${isMobileSummary ? 'text-[12px] font-medium leading-[1.4] break-words' : 'text-[10px] font-bold leading-snug'} text-slate-900`}>
                    {formData.tripType === TripTypeRental
                      ? LOCAL_PACKAGES.find(p => p.id === formData.localPackage)?.label
                      : formData.drop}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {isMobileSummary ? (
            <div className="grid grid-cols-3 gap-2 border-y border-slate-100 py-2">
              <div className="min-w-0">
                <span className="text-[10px] font-medium text-slate-600 uppercase tracking-widest block mb-1">Departure</span>
                <p className="text-[12px] font-normal text-slate-900 truncate">{formData.date}</p>
                <p className="text-[12px] font-normal text-slate-900 truncate mt-0.5">{formatTime12Hour(formData.time)}</p>
              </div>
              <div className="min-w-0 border-l border-slate-100 pl-2">
                <span className="text-[10px] font-medium text-slate-600 uppercase tracking-widest block mb-1">Vehicle</span>
                <p className="text-[12px] font-normal text-slate-900 uppercase truncate">{formData.vehicleType}</p>
              </div>
              <div className="min-w-0 border-l border-slate-100 pl-2">
                <span className="text-[10px] font-medium text-slate-600 uppercase tracking-widest block mb-1">Mobile</span>
                <p className="text-[12px] font-normal text-slate-900 truncate">{formData.phone}</p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 pt-2">
              <div>
                <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest block mb-0.5">Departure</span>
                <div className="flex items-center gap-1.5">
                  <Calendar size={12} className="text-[#C81E38]" />
                  <p className="text-[10px] font-bold text-slate-900">{formData.date}</p>
                </div>
                <div className="flex items-center gap-1.5 mt-1">
                  <Clock size={12} className="text-[#C81E38]" />
                  <p className="text-[10px] font-bold text-slate-900">{formatTime12Hour(formData.time)}</p>
                </div>
              </div>
              <div>
                <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest block mb-0.5">Vehicle</span>
                <div className="flex items-center gap-1.5">
                  <Car size={12} className="text-[#C81E38]" />
                  <p className="text-[10px] font-bold text-slate-900 uppercase truncate">{formData.vehicleType}</p>
                </div>
                <div className="flex items-center gap-1.5 mt-1">
                  <Phone size={12} className="text-[#C81E38]" />
                  <p className="text-[10px] font-bold text-slate-900">{formData.phone}</p>
                </div>
              </div>
            </div>
          )}

          <div className={`flex justify-between items-end
            ${isMobileSummary ? 'pt-0' : 'border-t border-slate-100 pt-4'}
          `}>
            <div>
              <span className={`${isMobileSummary ? 'text-[10px] font-medium text-slate-600' : 'text-[8px] font-black text-slate-400'} uppercase tracking-widest block mb-0.5`}>Estimated Distance</span>
              <span className={`${isMobileSummary ? 'text-[14px]' : 'text-xs'} font-bold text-[#C81E38]`}>{formData.distance}</span>
            </div>
            <div className="text-right">
              <span className={`${isMobileSummary ? 'text-[10px] font-medium text-slate-600' : 'text-[8px] font-black text-slate-400'} uppercase tracking-widest block mb-0.5`}>Estimated Fare</span>
              <span className={`font-bold text-slate-900 ${isMobileSummary ? 'text-[20px]' : 'text-2xl'}`}>{formData.estimatedFare}</span>
            </div>
          </div>

          <div className={`text-left ${isMobileSummary ? 'pt-0' : 'border-t border-slate-100 pt-2.5'}`}>
            <button
              type="button"
              aria-expanded={fareTermsExpanded}
              onClick={() => setFareTermsExpanded(prev => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-normal text-black underline underline-offset-2"
            >
              <span>View Details &amp; Terms</span>
              {fareTermsExpanded ? <ChevronUp size={14} strokeWidth={2} /> : <ChevronDown size={14} strokeWidth={2} />}
            </button>
            {fareTermsExpanded && (
              <div className={`mt-1 rounded-lg bg-[#F6F7F8] px-2 py-1.5 text-black font-normal leading-[1.4] ${language === 'ta' ? 'text-[11px]' : 'text-[10px]'}`}>
                Estimated fare. Toll, permit, parking, out-of-city &amp; other charges extra. Final fare varies by distance &amp; charges. T&amp;C apply.
              </div>
            )}
          </div>
        </div>

            </div>
            {/* Sticky Footer */}
            <div data-sheet-android-drag-surface="footer" className={`${isMapActive ? 'pt-3 border-t border-slate-100  bg-white/95  md:bg-transparent shrink-0' : ''} flex gap-3 ${isMapActive && isAndroidBrowser ? 'touch-none' : ''}`}>
              <button
                type="button"
                onClick={() => {
                  setStep(3);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="p-4 bg-slate-50  text-slate-400 rounded-xl border border-slate-100  active:scale-95 transition-all"
              >
                <ArrowLeft size={20} />
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 bg-[#C81E38] hover:bg-[#A9182F] text-white font-bold py-4 rounded-2xl shadow-lg shadow-[#C81E38]/20 uppercase tracking-widest text-xs active:scale-95 transition-all flex items-center justify-center gap-2"
              >
                {loading ? 'Booking...' : (
                  <>
                    Confirm & Book Now <CheckCircle2 size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </form>
      {step === 4 && whatsappFallback && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center">
          <p className="mb-2 text-[11px] font-medium normal-case leading-4 tracking-normal text-slate-600">{whatsappFallback.message}</p>
          <button
            type="button"
            onClick={() => {
              window.open(whatsappFallback.url, '_blank', 'noopener,noreferrer');
              setWhatsappFallback(null);
            }}
            className="w-full rounded-2xl bg-[#25D366] py-3 text-[10px] font-black uppercase tracking-widest text-white shadow-lg active:scale-95"
          >
            Send Booking via WhatsApp
          </button>
        </div>
      )}
      </div>
      
      {mobileSearchType && (
        <LocationSearchOverlay 
          type={mobileSearchType}
          googleLoaded={googleLoaded}
          initialValue={mobileSearchType === 'pickup' ? formData.pickup : formData.drop}
          onClose={() => {
            setMobileSearchType(null);
            setSheetPosition('half');
          }}
          onSelect={async (address, placeData) => {
            if (mobileSearchType === 'pickup') {
              setFormData(prev => ({ ...prev, pickup: address, pickupData: placeData }));
              if (pickupRef.current) pickupRef.current.value = address;
            } else {
              setFormData(prev => ({ ...prev, drop: address, dropData: placeData }));
              if (dropRef.current) dropRef.current.value = address;
            }
            setMobileSearchType(null);
            setSheetPosition('half');
          }}
        />
      )}
    </div>
  );
};

