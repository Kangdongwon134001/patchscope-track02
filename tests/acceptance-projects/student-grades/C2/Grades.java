public class Grades {
  public static int averageScore(int total, int count) { return count == 0 ? 0 : total / count; }
  public static int isPassing(int score) { return score >= 60 ? 1 : 0; }
  public static int gradeRank(int score) { return score >= 90 ? 3 : score >= 75 ? 2 : 1; }
  public static void main(String[] args) throws Exception {
    Class<?>[] types = new Class<?>[args.length - 1];
    Object[] values = new Object[args.length - 1];
    for (int i = 1; i < args.length; i++) { types[i-1] = int.class; values[i-1] = Integer.parseInt(args[i]); }
    try { System.out.print(Grades.class.getMethod(args[0], types).invoke(null, values)); }
    catch (NoSuchMethodException e) { System.out.print("null"); }
  }
}
