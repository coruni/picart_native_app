import { Stack, router } from "expo-router";
import { useRef } from "react";
import { CollectionForm } from "@/components/profile/CollectionsTab";

export default function CreateCollectionScreen() {
  const savingRef = useRef(false);
  return <>
    <Stack.Screen options={{ gestureEnabled: false }} />
    <CollectionForm savingRef={savingRef} onClose={() => { if (!savingRef.current) router.back(); }} onCreated={() => router.back()} />
  </>;
}
