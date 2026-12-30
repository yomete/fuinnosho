"use client";

import { useState, useEffect } from "react";
import { Film } from "@/lib/utils";
import { getDeletedFilms } from "@/app/actions/films";
import { DeletedFilmsTable } from "./deleted-films-table";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { ChevronDown, Trash2 } from "lucide-react";

export function DeletedFilmsSection({ activeFilmCount }: { activeFilmCount: number }) {
  const [isOpen, setIsOpen] = useState(false);
  const [deletedFilms, setDeletedFilms] = useState<Film[] | null>();
  const [refresh, setRefresh] = useState(0);
  const reload = () => setRefresh((value) => value + 1);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setDeletedFilms(undefined);
    getDeletedFilms()
      .then(({ data }) => {
        if (!cancelled) setDeletedFilms(data);
      })
      .catch(() => {
        if (!cancelled) setDeletedFilms(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeFilmCount, refresh]);

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className="px-2 sm:px-0">
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          className="w-full justify-between text-[#8a8078] hover:text-[#e8e4e0] hover:bg-[#2a2420]/50 py-3"
        >
          <span className="flex items-center gap-2">
            <Trash2 className="h-4 w-4" />
            Deleted Films
            {isOpen && deletedFilms && deletedFilms.length > 0 && (
              <span className="text-xs bg-[#2a2420] px-2 py-0.5 rounded">
                {deletedFilms.length}
              </span>
            )}
          </span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2">
        <div className="rounded-lg border border-[#2a2420] bg-[#1a1614] p-4">
          {deletedFilms === undefined ? (
            <div role="status" className="text-center py-4 text-[#8a8078]">Loading…</div>
          ) : deletedFilms === null ? (
            <div className="flex flex-wrap items-center justify-center gap-3 py-4">
              <span role="status">Couldn’t load deleted films.</span>
              <Button variant="outline" className="min-h-11" onClick={reload}>Try again</Button>
            </div>
          ) : (
            <DeletedFilmsTable films={deletedFilms} onPermanentDelete={reload} />
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
