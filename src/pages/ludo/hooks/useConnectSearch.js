import { useCallback, useEffect, useRef, useState } from "react";
import api from "../../../api/api";

/** This player's connects, and a people search while they type (Ludo and chess). */
export const useConnectSearch = (me, active) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [list, setList] = useState([]);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!active || !me) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get("/connects/getConnects", { params: { profile: me } });
        const body = res?.data;
        const users = Array.isArray(body) ? body : Array.isArray(body?.connects) ? body.connects : [];
        if (!cancelled) setList(users.filter((u) => u?._id && String(u._id) !== String(me)));
      } catch (_e) {
        if (!cancelled) setList([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, me]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const onChange = useCallback(
    (text) => {
      setQuery(text);
      clearTimeout(timerRef.current);
      const q = (text || "").trim();
      if (q.length < 2) {
        setResults([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      timerRef.current = setTimeout(async () => {
        try {
          const res = await api.get(`/search?input=${encodeURIComponent(q)}`);
          const body = res?.data;
          const users = Array.isArray(body) ? body : Array.isArray(body?.users) ? body.users : [];
          setResults(users.filter((u) => u?._id && String(u._id) !== String(me)));
        } catch (_e) {
          setResults([]);
        } finally {
          setLoading(false);
        }
      }, 300);
    },
    [me],
  );

  return { query, results, loading, list, onChange };
};
