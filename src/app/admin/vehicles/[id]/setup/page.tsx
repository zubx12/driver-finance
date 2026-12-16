'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronLeft, UserPlus, Car, CheckCircle2, Percent } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/ToastProvider';
import { readApiError } from '@/lib/http/apiError';
import {
  SearchableDriverPicker,
  type DriverPickerValue,
} from '@/components/admin/SearchableDriverPicker';
import {
  CreateDriverModal,
  type CreatedDriverResult,
} from '@/components/admin/CreateDriverModal';

export default function VehicleSetupPage() {
  const params = useParams();
  const vehicleId = params.id as string;
  const toast = useToast();
  const [vehicle, setVehicle] = useState<{ make: string; model: string; plate_number: string } | null>(null);
  const [assignedDriver, setAssignedDriver] = useState<DriverPickerValue | null>(null);
  const [isAssigning, setIsAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [driverPayType, setDriverPayType] = useState<'commission' | 'fixed_salary'>('commission');
  const [driverCommission, setDriverCommission] = useState('35.0');
  const [driverSalary, setDriverSalary] = useState('4000.00');
  const [driverBonus, setDriverBonus] = useState('0');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from('vehicles')
      .select('make,model,plate_number')
      .eq('id', vehicleId)
      .single()
      .then(({ data }) => {
        if (data) setVehicle(data);
      });

    supabase
      .from('drivers')
      .select('id, name, username')
      .eq('vehicle_id', vehicleId)
      .maybeSingle()
      .then(({ data }) => {
        setAssignedDriver(data ? (data as DriverPickerValue) : null);
      });

    supabase
      .from('driver_compensation')
      .select('compensation_type, commission_percentage, fixed_salary_amount, bonus_rate')
      .eq('vehicle_id', vehicleId)
      .is('effective_to', null)
      .maybeSingle()
      .then(({ data: comp }) => {
        if (comp) {
          setDriverPayType(comp.compensation_type as 'commission' | 'fixed_salary');
          if (comp.commission_percentage != null) setDriverCommission(String(comp.commission_percentage));
          if (comp.fixed_salary_amount != null) setDriverSalary(String(comp.fixed_salary_amount));
          if (comp.bonus_rate != null) setDriverBonus(String(comp.bonus_rate));
        }
      });
  }, [vehicleId]);

  const handleAssignDriver = async (driver: DriverPickerValue | null) => {
    const prevDriver = assignedDriver;
    setIsAssigning(true);
    setAssignError(null);
    setError(null);
    setAssignedDriver(driver);
    try {
      const res = await fetch('/api/admin/assign-driver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vehicle_id: vehicleId, driver_id: driver?.id || null }),
      });
      if (!res.ok) {
        const msg = await readApiError(res, 'Could not assign driver.');
        setAssignedDriver(prevDriver);
        setAssignError(msg);
        toast.error(msg);
        return;
      }
      toast.success(
        driver ? `${driver.name} assigned to ${vehicleLabel}` : `Driver unassigned from ${vehicleLabel}`
      );
    } catch {
      setAssignedDriver(prevDriver);
      const msg = 'Network error while updating driver assignment.';
      setAssignError(msg);
      toast.error(msg);
    } finally {
      setIsAssigning(false);
    }
  };

  const handleDriverCreated = (created: CreatedDriverResult) => {
    setAssignedDriver({ id: created.id, name: created.name, username: created.username });
    if (created.paySetup) {
      setDriverPayType(created.paySetup.driverPayType);
      setDriverCommission(created.paySetup.driverCommission);
      setDriverSalary(created.paySetup.driverSalary);
      setDriverBonus(created.paySetup.driverBonus);
    }
  };

  const assignedDriverId = assignedDriver?.id ?? '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignedDriverId) {
      setError('Assign an active driver before saving pay terms.');
      return;
    }

    setIsSubmitting(true); setError(null);
    const res = await fetch('/api/admin/vehicle-splits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vehicleId,
        driverPayType,
        driverCommission,
        driverSalary,
        driverBonus,
      }),
    });
    const json = await res.json();
    setIsSubmitting(false);
    if (!res.ok) {
      const msg = json.message || json.error || 'Failed to save driver pay setup.';
      setError(msg);
      toast.error(msg);
      return;
    }
    toast.success(`Driver pay terms saved for ${vehicleLabel}`);
    setIsSuccess(true);
  };

  const vehicleLabel = vehicle ? `${vehicle.make} ${vehicle.model}` : 'Vehicle';
  const plateLabel = vehicle?.plate_number ?? '';

  if (isSuccess) {
    return (
      <div className="max-w-xl mx-auto mt-12">
        <div className="bg-surface border border-line rounded-xl p-8 shadow-sm text-center">
          <div className="mx-auto w-12 h-12 bg-success/10 rounded-full flex items-center justify-center mb-6">
            <CheckCircle2 className="h-6 w-6 text-success" />
          </div>
          <h2 className="text-2xl font-bold text-ink mb-2">Setup Complete</h2>
          <p className="text-ink-soft mb-8">
            Driver assignment and pay terms saved for {vehicleLabel}. They apply to future monthly salary runs.
          </p>
          <div className="mt-8 pt-6 border-t border-line">
            <Link href="/admin/vehicles">
              <button className="w-full h-11 bg-navy hover:bg-navy/90 text-white font-medium rounded-lg">
                Return to Vehicles
              </button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div className="flex items-center gap-4">
        <Link href="/admin/vehicles">
          <button className="h-10 w-10 flex items-center justify-center rounded-lg border border-line text-ink hover:bg-canvas">
            <ChevronLeft className="h-5 w-5" />
          </button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold text-ink">Vehicle Setup</h1>
          <p className="text-ink-soft flex items-center gap-2">
            <Car className="h-5 w-5" /> {vehicleLabel} · <span className="font-mono">{plateLabel}</span>
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* ASSIGNED DRIVER */}
        <div className="bg-surface border border-line rounded-xl shadow-sm">
          <div className="p-6 border-b border-line bg-canvas/50 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xl font-bold flex items-center gap-2 text-ink">
                <UserPlus className="h-5 w-5 text-navy" />
                Assigned Driver
              </h3>
              <p className="text-sm text-ink-soft">
                Select an existing driver or create a new driver with Iqama, phone, and pay terms.
              </p>
            </div>
            <CreateDriverModal
              vehicleId={vehicleId}
              vehicleLabel={`${vehicleLabel}${plateLabel ? ` · ${plateLabel}` : ''}`}
              defaultPayType={driverPayType}
              defaultCommission={driverCommission}
              defaultSalary={driverSalary}
              defaultBonus={driverBonus}
              onCreated={handleDriverCreated}
            />
          </div>
          <div className="p-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1">
                <SearchableDriverPicker
                  currentDriver={assignedDriver}
                  disabled={isAssigning}
                  onSelect={handleAssignDriver}
                />
              </div>
            </div>
            {isAssigning && <p className="text-xs text-navy mt-2">Saving assignment...</p>}
            {assignError && (
              <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 font-medium">
                {assignError}
              </p>
            )}
            {!isAssigning && !assignError && assignedDriverId && (
              <p className="text-xs text-success mt-2 flex items-center gap-1">
                <CheckCircle2 className="h-4 w-4" /> Driver assigned to this vehicle
              </p>
            )}
          </div>
        </div>

        {/* DRIVER PAY SETUP */}
        <div className="bg-surface border border-line rounded-xl shadow-sm overflow-hidden">
          <div className="p-6 border-b border-line bg-canvas/50">
            <h3 className="text-xl font-bold text-ink">Driver Pay Setup</h3>
            <p className="text-sm text-ink-soft">Configure compensation for the assigned driver.</p>
            {!assignedDriverId && (
              <p className="mt-2 text-sm font-medium text-warning">
                Assign an active driver above before saving pay terms.
              </p>
            )}
          </div>
          <div className="p-6 space-y-6">
            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => setDriverPayType('commission')}
                className={`flex-1 p-4 border rounded-xl flex flex-col items-center text-center ${
                  driverPayType === 'commission'
                    ? 'border-navy bg-navy text-white'
                    : 'border-line bg-surface text-ink hover:bg-canvas'
                }`}
              >
                <Percent className="h-5 w-5 mb-2" />
                <span className="font-bold">Commission</span>
                <span className={`text-xs mt-1 ${driverPayType === 'commission' ? 'text-white/80' : 'text-ink-soft'}`}>Percentage of Net Revenue</span>
              </button>

              <button
                type="button"
                onClick={() => setDriverPayType('fixed_salary')}
                className={`flex-1 p-4 border rounded-xl flex flex-col items-center text-center ${
                  driverPayType === 'fixed_salary'
                    ? 'border-navy bg-navy text-white'
                    : 'border-line bg-surface text-ink hover:bg-canvas'
                }`}
              >
                <span className="font-bold text-xl mb-1">SAR</span>
                <span className="font-bold">Fixed Salary</span>
                <span className={`text-xs mt-1 ${driverPayType === 'fixed_salary' ? 'text-white/80' : 'text-ink-soft'}`}>Fixed amount per month</span>
              </button>
            </div>

            <div className="pt-4 border-t border-line">
              {driverPayType === 'commission' ? (
                <div className="space-y-2 max-w-xs">
                  <label className="text-sm font-medium text-ink">Commission Percentage</label>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      step="0.1"
                      value={driverCommission}
                      onChange={(e) => setDriverCommission(e.target.value)}
                      className="w-full h-11 pr-8 bg-surface border border-line rounded-lg font-bold text-lg text-ink focus:outline-none focus:ring-2 focus:ring-navy/25 px-3"
                    />
                    <Percent className="absolute right-3 h-4 w-4 text-ink-soft" />
                  </div>
                  <p className="text-xs text-ink-soft">Calculated on the driver&apos;s own vehicle net revenue.</p>
                </div>
              ) : (
                <div className="space-y-4 max-w-xs">
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-ink">Fixed Salary Amount (SAR)</label>
                    <input
                      type="number"
                      step="100"
                      value={driverSalary}
                      onChange={(e) => setDriverSalary(e.target.value)}
                      className="w-full h-11 bg-surface border border-line rounded-lg font-bold text-lg text-ink focus:outline-none focus:ring-2 focus:ring-navy/25 px-3"
                    />
                    <p className="text-xs text-ink-soft">Paid monthly regardless of vehicle revenue (pro-rated by days).</p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium text-ink">Performance Bonus % <span className="text-ink-soft font-normal">(optional)</span></label>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="50"
                        value={driverBonus}
                        onChange={(e) => setDriverBonus(e.target.value)}
                        className="w-full h-11 pr-8 bg-surface border border-line rounded-lg font-bold text-lg text-ink focus:outline-none focus:ring-2 focus:ring-navy/25 px-3"
                      />
                      <Percent className="absolute right-3 h-4 w-4 text-ink-soft" />
                    </div>
                    <p className="text-xs text-ink-soft">Bonus on positive net revenue after expenses. 0 = no bonus.</p>
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div className="p-3 bg-danger/10 text-danger border border-danger/20 rounded-lg text-sm font-medium">
                {error}
              </div>
            )}

            <div className="pt-4 border-t border-line flex justify-end">
              <button
                type="submit"
                disabled={!assignedDriverId || isSubmitting}
                className="h-11 px-6 rounded-lg font-semibold bg-navy text-white hover:bg-navy/90 disabled:opacity-50"
              >
                {isSubmitting ? 'Saving...' : 'Save Driver Pay'}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
