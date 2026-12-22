#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int removeStock(int stock, int amount) { return stock > amount ? stock - amount : 0; }
int stockValue(int stock, int price) { return stock * price; }
int lowStock(int stock) { return stock < 5 ? 1 : 0; }
int main(int argc, char **argv) {
  if (argc < 3) return 1;
  if (!strcmp(argv[1], "removeStock") && argc == 4) { printf("%d", removeStock(atoi(argv[2]), atoi(argv[3]))); return 0; }
  if (!strcmp(argv[1], "stockValue") && argc == 4) { printf("%d", stockValue(atoi(argv[2]), atoi(argv[3]))); return 0; }
  if (!strcmp(argv[1], "lowStock") && argc == 3) { printf("%d", lowStock(atoi(argv[2]))); return 0; }
  printf("null"); return 0;
}
