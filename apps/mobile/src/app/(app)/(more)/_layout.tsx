import { Stack } from "expo-router";

/**
 * More and every tool it opens. Living inside the tabs keeps the phone tab bar (with More
 * active) and the iPad sidebar on tool screens; the stack keeps back navigation between them.
 */
export const unstable_settings = { initialRouteName: "operations" };

export default function MoreLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
