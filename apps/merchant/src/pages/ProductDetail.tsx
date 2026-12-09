import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { ProductFacts, ProductMast, ProductNotes } from "../components/products/ProductParts.js";
import { ProductPhotos } from "../components/products/ProductPhotos.js";
import { DeleteProductSheet, EditProductSheet, StockSheet } from "../components/products/ProductSheets.js";
import { StockCard } from "../components/products/StockCard.js";
import { ApiClientError } from "../lib/api.js";
import { useMovementPages, useProduct, useProductAction } from "../lib/parts-products-api.js";
import { sentWords } from "../lib/product-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

const errText = (err: unknown) => (err instanceof ApiClientError ? err.message : "Something went wrong. Try again.");

/**
 * One product on v2 (Phase 7 M7a, docs/decisions/parts.md "The merchant's
 * products dashboard"): the mast with send, edit, stock, pause and delete
 * by status, CRAL's notes, stock with its whole history, the part's facts
 * and photos. Same calls as before; an edit sends only what changed.
 * Keyed by id so nothing carries over between products. Not from a canvas
 * file: v2 tokens.
 */
export function ProductDetail(): JSX.Element {
  const { productId } = useParams();
  return <ProductPage key={productId} productId={productId} />;
}

function ProductPage({ productId }: { productId: string | undefined }): JSX.Element {
  const navigate = useNavigate();
  const flash = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const q = useProduct(productId);
  const moves = useMovementPages(productId);
  const p = q.data;
  const loading = !p && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  usePageTitle(p ? p.title : "Product");

  const id = productId ?? "";
  const submit = useProductAction(id, "submit");
  const pause = useProductAction(id, "pause");
  const resume = useProductAction(id, "resume");
  const [sheet, setSheet] = useState<null | "edit" | "stock" | "delete">(null);
  const [actionError, setActionError] = useState<string | null>(null);

  /** After a failed move: a lost response may have landed, so read the product again. */
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["parts-products"] });
    void qc.invalidateQueries({ queryKey: ["parts-product", productId] });
  };

  const back = (
    <Link to="/products" className="m-vh__back">
      <Icon name="chevron-left" size={18} /> All products
    </Link>
  );

  // A 404 wins over data kept from before; any other failure is a load error, not "not yours".
  const notFound = !productId || (q.error instanceof ApiClientError && q.error.status === 404);
  if (!p || notFound) {
    let state: JSX.Element;
    if (notFound) {
      // The API's 404 `product_not_found`.
      state = <EmptyState title="Product not found">That product isn't on your account.</EmptyState>;
    } else if (loading && online) {
      state = (
        <>
          {slow && <SlowBar />}
          <Skeleton h={28} w={160} />
          <Skeleton h={40} w={260} />
          <Skeleton h={200} r={16} />
        </>
      );
    } else if (online && !q.isPending) {
      state = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      state = <OfflineState onRetry={() => void q.refetch()} />;
    }
    return (
      <div className="m-vh" aria-busy={loading || undefined}>
        {back}
        {state}
      </div>
    );
  }

  const fail = (err: unknown) => {
    setActionError(errText(err));
    refresh();
  };
  const moveList = moves.data?.pages.flatMap((pg) => pg.data);

  return (
    <div className="m-vh m-vh--detail">
      {back}
      {!online && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}

      <ProductMast
        p={p}
        online={online}
        sending={submit.isPending}
        pausing={pause.isPending || resume.isPending}
        error={actionError}
        onSend={() => {
          setActionError(null);
          submit.mutate(undefined, { onSuccess: (next) => flash(sentWords(next), "#57D69E"), onError: fail });
        }}
        onEdit={() => setSheet("edit")}
        onStock={() => setSheet("stock")}
        onPause={() => {
          setActionError(null);
          if (p.status === "live") pause.mutate(undefined, { onSuccess: () => flash("Paused. Customers can't see it.", "#8C97A8"), onError: fail });
          else resume.mutate(undefined, { onSuccess: () => flash("On sale again.", "#57D69E"), onError: fail });
        }}
        onDelete={() => setSheet("delete")}
      />

      <ProductNotes p={p} />
      <StockCard
        p={p}
        moves={moveList}
        loading={moves.fetchStatus === "fetching" && !moves.data}
        failed={moves.isError && !moves.data}
        hasMore={Boolean(moves.hasNextPage)}
        loadingMore={moves.isFetchingNextPage}
        moreFailed={moves.isFetchNextPageError}
        online={online}
        onRetry={() => void moves.refetch()}
        onMore={() => void moves.fetchNextPage()}
      />
      <ProductFacts p={p} />
      <ProductPhotos p={p} flash={flash} onRefresh={refresh} />

      {sheet === "edit" && <EditProductSheet p={p} onClose={() => setSheet(null)} onRefresh={refresh} />}
      {sheet === "stock" && <StockSheet p={p} onClose={() => setSheet(null)} onRefresh={refresh} />}
      {sheet === "delete" && <DeleteProductSheet p={p} onClose={() => setSheet(null)} onDeleted={() => navigate("/products")} onRefresh={refresh} />}
    </div>
  );
}
