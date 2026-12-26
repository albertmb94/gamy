import { useState } from 'react';
import { ModalOverlay } from '../../components/ui/ModalOverlay';
import { Label } from '../../components/ui/label';
import { getPrices, playsForMoney, setPrices, type RemigioPrices } from '../engine';
import type { RemigioSession } from '../types';
import { MoneyField } from './NumberDraftInput';
import { PaymentsList } from './Summary';

const FIELDS: [keyof RemigioPrices, string][] = [['round', 'Ronda'], ['game', 'Partida'], ['reentry', 'Reenganche']];

/** Pone (o corrige) los precios de una partida; las cuentas se rehacen solas. */
export function PricesDialog({
  session,
  suggested,
  onSave,
  onClose,
}: {
  session: RemigioSession;
  /** Los de la última partida con dinero. */
  suggested: RemigioPrices | null;
  onSave: (prices: RemigioPrices) => void;
  onClose: () => void;
}) {
  const priced = playsForMoney(session);
  const [prices, setValues] = useState(priced || !suggested ? getPrices(session) : suggested);
  const preview = setPrices(session, prices);
  const title = priced ? 'Cambiar precios' : 'Poner precios';

  return (
    <ModalOverlay onClick={onClose} top>
      <div role="dialog" aria-modal="true" aria-label={title} className="modal-panel space-y-5 p-5" onClick={(e) => e.stopPropagation()}>
        <div>
          <h2 className="text-2xl font-extrabold tracking-[-0.03em]">{title}</h2>
          <p className="text-base text-muted-foreground">
            En euros.{!priced && suggested ? ' Los de vuestra última partida.' : ''} Los puntos y las rondas no cambian.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {FIELDS.map(([key, label]) => (
            <div key={key} className="space-y-2">
              <Label htmlFor={`price-${key}`}>{label}</Label>
              <MoneyField id={`price-${key}`} value={prices[key]} onCommit={(n) => setValues((p) => ({ ...p, [key]: n }))} />
            </div>
          ))}
        </div>
        {session.status === 'finished' && playsForMoney(preview) && (
          <section>
            <h3 className="heading rule pb-1.5 pt-2.5">Así quedaría</h3>
            <PaymentsList session={preview} />
          </section>
        )}
        <div className="space-y-1">
          <button onClick={() => onSave(prices)} className="btn btn-lg btn-primary w-full">Guardar precios</button>
          <button onClick={onClose} className="btn w-full">Cancelar</button>
        </div>
      </div>
    </ModalOverlay>
  );
}
