/**
 * The server-action wrapper around the meeting engine. The engine owns every rule; the action
 * exists so the office view can trigger the 3D walk-in from a client component.
 */
export interface MeetingPorts<Input, Result> {
  convene(input: Input): Promise<Result>;
}

export async function holdMeeting<Input, Result>(input: Input, ports: MeetingPorts<Input, Result>): Promise<Result> {
  return ports.convene(input);
}
