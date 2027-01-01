'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useEffect, useState, useRef } from 'react';
import { api, asList } from '@/lib/api-client';
import { getAdminSalonId } from '@/lib/salon-scope';
import { useToast } from '@/hooks/use-toast';
import dynamic from 'next/dynamic';
import { Search, Plus, Trash2 } from 'lucide-react';

// Dynamically import Leaflet CSS only on client side
if (typeof window !== 'undefined') {
  require('leaflet/dist/leaflet.css');
}

// Dynamic import for MapWrapper to avoid SSR issues
const MapWrapper = dynamic(() => import('./map-wrapper').then((mod) => ({ default: mod.MapWrapper })), { 
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-slate-50">
      <p className="text-slate-500">Loading map...</p>
    </div>
  )
});

interface MapCardProps {
  latitude?: string;
  longitude?: string;
  location?: string;
  onLatitudeChange?: (value: string) => void;
  onLongitudeChange?: (value: string) => void;
  salonId?: string | null;
  onSave?: () => void;
}

export function MapCard({ 
  latitude = '', 
  longitude = '', 
  location = '',
  onLatitudeChange,
  onLongitudeChange,
  salonId,
  onSave
}: MapCardProps) {
  const { toast } = useToast();
  const [markerPosition, setMarkerPosition] = useState<[number, number] | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isMapReady, setIsMapReady] = useState(false);
  const [addressInput, setAddressInput] = useState('');
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [mapCenter, setMapCenter] = useState<[number, number]>([31.5204, 74.3587]);
  const [mapImages, setMapImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [locationPlaceholder, setLocationPlaceholder] = useState('');

  // Default to Lahore coordinates
  const defaultCenter: [number, number] = [31.5204, 74.3587];

  // Initialize marker position from props or default
  useEffect(() => {
    if (latitude && longitude) {
      const lat = parseFloat(latitude);
      const lng = parseFloat(longitude);
      if (!isNaN(lat) && !isNaN(lng)) {
        setMarkerPosition([lat, lng]);
        setMapCenter([lat, lng]);
      }
    } else {
      setMarkerPosition(null);
    }
  }, [latitude, longitude]);

  // Set map as ready after component mounts
  useEffect(() => {
    setIsMapReady(true);
  }, []);

  // Load existing map images and location from DB
  useEffect(() => {
    (async () => {
      try {
        const id = salonId || getAdminSalonId();
        const data = (id
          ? await api.salon(id).catch(() => null)
          : asList<any>(await api.salons())[0]) as any;
        const urls = (data?.map_image_urls as string[]) || [];
        if (Array.isArray(urls)) setMapImages(urls);
        // Load location as placeholder if available
        if (data?.location && typeof data.location === 'string') {
          setLocationPlaceholder(data.location);
        }
      } catch (e) {
        // ignore
      }
    })();
  }, [salonId]);

  // Update location placeholder when location prop changes
  useEffect(() => {
    if (location) {
      setLocationPlaceholder(location);
    }
  }, [location]);

  const handleMapClick = (lat: number, lng: number) => {
    setMarkerPosition([lat, lng]);
    setMapCenter([lat, lng]);
    onLatitudeChange?.(lat.toString());
    onLongitudeChange?.(lng.toString());
  };

  const MAX_LOCATION_IMAGE_SIZE = 1.5 * 1024 * 1024;
  const MAX_LOCATION_IMAGE_DIMENSION = 1400;

  async function optimizeMapImage(file: File): Promise<File> {
    if (!file.type.startsWith('image/')) return file;
    if (file.size <= MAX_LOCATION_IMAGE_SIZE) return file;

    const reader = new FileReader();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = dataUrl;
    });

    const maxDim = Math.max(img.width, img.height);
    const scale = Math.min(1, MAX_LOCATION_IMAGE_DIMENSION / maxDim);
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.8)
    );
    if (!blob) return file;

    const optimizedFile = new File([blob], `${file.name.replace(/\.\w+$/, '')}.webp`, {
      type: 'image/webp',
      lastModified: Date.now(),
    });

    return optimizedFile.size < file.size ? optimizedFile : file;
  }

  async function handleUploadSingleImage(file: File, index: number) {
    if (mapImages.length >= 4) {
      toast({ 
        title: 'Limit reached', 
        description: 'Maximum 4 location images allowed.', 
        variant: 'destructive' 
      });
      return;
    }

    setUploading(true);
    try {
      if (file.size > MAX_LOCATION_IMAGE_SIZE) {
        toast({
          title: 'Image too large',
          description: `Each location image must be below ${(MAX_LOCATION_IMAGE_SIZE / (1024 * 1024)).toFixed(1)} MB.`,
          variant: 'destructive',
        });
        return;
      }

      const optimized = await optimizeMapImage(file);
      if (optimized.size > MAX_LOCATION_IMAGE_SIZE) {
        toast({
          title: 'Still too large',
          description: `${file.name} is larger than ${(MAX_LOCATION_IMAGE_SIZE / (1024 * 1024)).toFixed(1)} MB even after optimization.`,
          variant: 'destructive',
        });
        return;
      }

      const folder = `map-images/${(salonId || 'default')}`;
      const bucket = 'salon-images';
      const ext = optimized.name.split('.').pop();
      const fileName = `map-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const filePath = `${folder}/${fileName}`;
      
      const uploaded = (await api.upload(optimized, bucket, salonId || undefined)) as any;
      const publicUrl = uploaded.publicUrl || uploaded.public_url || uploaded.url;
      if (!publicUrl) throw new Error('Failed to get public URL');
      const pub = { publicUrl };
      
      // Append the new image to the array
      const updatedImages = [...mapImages, pub.publicUrl];
      setMapImages(updatedImages);
      
      // Persist to DB
      const existingSalonId = salonId || getAdminSalonId();
      if (existingSalonId) {
        await api.updateSalon(existingSalonId, { map_image_urls: updatedImages as any });
      } else {
        await api.createSalon({ name: 'Salon', map_image_urls: updatedImages as any });
      }
      toast({ title: 'Uploaded', description: 'Location image uploaded successfully.' });
    } catch (e: any) {
      toast({ title: 'Upload failed', description: e.message || 'Could not upload image', variant: 'destructive' });
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteMapImage(url: string) {
    try {
      // Extract path after /object/public/{bucket}/
      const idx = url.indexOf('/storage/v1/object/public/');
      if (idx === -1) return;
      const after = url.substring(idx + '/storage/v1/object/public/'.length);
      const parts = after.split('/');
      const bucket = parts.shift() as string;
      const path = parts.join('/');
      void path;
      void bucket;
      
      // Remove the image from the array
      const next = mapImages.filter((u) => u !== url);
      setMapImages(next);
      
      // Persist to DB
      const existingSalonId = salonId || getAdminSalonId();
      if (existingSalonId) {
        await api.updateSalon(existingSalonId, { map_image_urls: next as any });
      }
      toast({ title: 'Deleted', description: 'Image deleted successfully.' });
    } catch (e: any) {
      toast({ title: 'Delete failed', description: e.message || 'Could not delete image', variant: 'destructive' });
    }
  }

  const handleGeocode = async () => {
    if (!addressInput.trim()) {
      toast({
        title: 'Error',
        description: 'Please enter an address to search.',
        variant: 'destructive',
      });
      return;
    }

    setIsGeocoding(true);
    try {
      // Use Nominatim API for geocoding
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(addressInput)}&limit=1`,
        {
          headers: {
            'User-Agent': 'Salon Admin Dashboard', // Required by Nominatim
          },
        }
      );

      if (!response.ok) {
        throw new Error('Failed to geocode address');
      }

      const data = await response.json();

      if (!data || data.length === 0) {
        toast({
          title: 'Not Found',
          description: 'Could not find the specified address. Please try a different search term.',
          variant: 'destructive',
        });
        return;
      }

      const result = data[0];
      const lat = parseFloat(result.lat);
      const lng = parseFloat(result.lon);

      if (isNaN(lat) || isNaN(lng)) {
        throw new Error('Invalid coordinates received');
      }

      // Update marker position and map center
      setMarkerPosition([lat, lng]);
      setMapCenter([lat, lng]);
      onLatitudeChange?.(lat.toString());
      onLongitudeChange?.(lng.toString());

      // Save the address to the location field in salons table
      const displayName = result.display_name || addressInput;
      try {
        const existingSalonId = salonId || getAdminSalonId();
        const existingSalon = existingSalonId
          ? ((await api.salon(existingSalonId).catch(() => null)) as any)
          : asList<any>(await api.salons())[0];

        const locationPayload = {
          location: displayName,
          latitude: lat,
          longitude: lng,
        };

        if (existingSalon) {
          await api.updateSalon(existingSalon.id, locationPayload);
        } else {
          await api.createSalon({
            name: 'Salon',
            ...locationPayload,
          });
        }
      } catch (dbError: any) {
        console.error('Error saving location to database:', dbError);
        // Don't fail the geocoding if DB save fails, just log it
      }

      toast({
        title: 'Success',
        description: `Found: ${displayName}`,
      });
    } catch (error: any) {
      console.error('Error geocoding address:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to geocode address. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsGeocoding(false);
    }
  };

  const handleAddressKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleGeocode();
    }
  };

  const handleSaveSalon = async () => {
    if (!markerPosition) {
      toast({
        title: 'Error',
        description: 'Please click on the map to place a pin first.',
        variant: 'destructive',
      });
      return;
    }

    setIsSaving(true);
    try {
      // Check if salon exists
      const existingSalonId = salonId || getAdminSalonId();
      const existingSalon = existingSalonId
        ? ((await api.salon(existingSalonId).catch(() => null)) as any)
        : asList<any>(await api.salons())[0];

      const payload = {
        latitude: markerPosition[0],
        longitude: markerPosition[1],
      };

      let error = null;
      try {
        if (existingSalon) {
          await api.updateSalon(existingSalon.id, payload);
        } else {
          await api.createSalon({
            name: 'Salon',
            ...payload,
          });
        }
      } catch (err: any) {
        error = err;
      }

      if (error) {
        throw error;
      }

      toast({
        title: 'Success',
        description: 'Location saved to salon profile successfully!',
      });

      // Call onSave callback if provided
      if (onSave) {
        onSave();
      }
    } catch (error: any) {
      console.error('Error saving location:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to save location to database.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
        <CardTitle>Map Location</CardTitle>
        <Button 
          onClick={handleSaveSalon} 
          disabled={!markerPosition || isSaving}
          size="sm"
        >
          {isSaving ? 'Saving...' : 'Save Location'}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Address Search */}
        <div className="space-y-2">
          <Label htmlFor="address">Search Address</Label>
          <div className="flex gap-2">
            <Input
              id="address"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              onKeyPress={handleAddressKeyPress}
              placeholder={locationPlaceholder || "e.g., BISE Sialkot Road Gujranwala"}
              className="flex-1"
              disabled={isGeocoding}
            />
            <Button
              onClick={handleGeocode}
              disabled={isGeocoding || !addressInput.trim()}
              className="shrink-0"
            >
              <Search className="h-4 w-4 mr-2" />
              {isGeocoding ? 'Finding...' : 'Find'}
            </Button>
          </div>
        </div>

        <div className="w-full h-[400px] rounded-md border overflow-hidden relative">
          {isMapReady && (
            <MapWrapper
              center={mapCenter}
              zoom={13}
              markerPosition={markerPosition}
              onMapClick={handleMapClick}
            />
          )}
        </div>
        
        {/* Hide raw lat/lng fields from admin preview to keep UI simple */}

        {markerPosition && (
          <div className="p-3 bg-slate-50 rounded-md border">
            <p className="text-sm text-slate-600">
              <strong>Selected Location:</strong> {markerPosition[0].toFixed(6)}, {markerPosition[1].toFixed(6)}
            </p>
          </div>
        )}

        {/* Map Images Upload */}
        <div className="pt-2 space-y-2">
          <Label>Location Images</Label>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {/* Display all uploaded images */}
            {mapImages.map((imageUrl, index) => (
              <div key={index} className="relative aspect-square border-2 border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                <img 
                  src={imageUrl} 
                  alt={`Location image ${index + 1}`} 
                  className="w-full h-full object-cover" 
                />
                <button
                  type="button"
                  onClick={() => handleDeleteMapImage(imageUrl)}
                  className="absolute top-2 right-2 bg-red-500 hover:bg-red-600 text-white rounded-full p-1.5 opacity-0 hover:opacity-100 transition-opacity z-10"
                  title="Delete image"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            
            {/* Show upload button only if less than 4 images */}
            {mapImages.length < 4 && (
              <div className="relative aspect-square border-2 border-dashed border-slate-300 rounded-lg overflow-hidden bg-slate-50">
                <label 
                  htmlFor={`map-image-upload-${mapImages.length}`}
                  className="w-full h-full flex flex-col items-center justify-center cursor-pointer hover:bg-slate-100 transition-colors"
                >
                  <input
                    id={`map-image-upload-${mapImages.length}`}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploading}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        handleUploadSingleImage(file, mapImages.length);
                        // Reset input so same file can be selected again
                        e.target.value = '';
                      }
                    }}
                  />
                  <Plus className="h-8 w-8 text-slate-400 mb-2" />
                  <span className="text-sm text-slate-600 font-medium">Upload image</span>
                </label>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}







