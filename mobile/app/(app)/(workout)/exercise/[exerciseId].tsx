import { useLocalSearchParams } from 'expo-router';
import { ExerciseHistoryScreen } from '@/exercises/exercise-history-screen';

/**
 * The Workout tab's route for one lift's history. The screen itself is shared
 * with the History tab's copy of this route - see the component's own comment
 * for why a shared screen rather than a shared route.
 */
export default function ExerciseHistoryRoute(): React.ReactElement {
  const { exerciseId } = useLocalSearchParams<{ exerciseId: string }>();
  return <ExerciseHistoryScreen exerciseId={exerciseId} />;
}
