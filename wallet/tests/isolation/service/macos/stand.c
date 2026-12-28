// The keeper and the agent of the stand, see README.md. It holds a made-up marker and signs nothing.
#include <Security/Security.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/sysctl.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

static char marker[64];

static int address(const char *path, struct sockaddr_un *out) {
  memset(out, 0, sizeof *out);
  out->sun_family = AF_UNIX;
  strlcpy(out->sun_path, path, sizeof out->sun_path);
  return socket(AF_UNIX, SOCK_STREAM, 0);
}

static OSStatus rights(AuthorizationRef ref, const char *name, const char *user, const char *password, AuthorizationFlags flags) {
  AuthorizationItem right = {name, 0, NULL, 0};
  AuthorizationRights set = {1, &right};
  AuthorizationItem given[2] = {{kAuthorizationEnvironmentUsername, user ? strlen(user) : 0, (void *)user, 0},
                                {kAuthorizationEnvironmentPassword, password ? strlen(password) : 0, (void *)password, 0}};
  AuthorizationEnvironment environment = {password ? 2 : 0, given};
  return AuthorizationCopyRights(ref, &set, &environment, flags, NULL);
}

// keeper <folder>: secret in <folder>/private, a child with the marker in its environment, a socket in <folder>/run.
static int keeper(const char *folder) {
  char path[256];
  snprintf(path, sizeof path, "%s/private/secret", folder);
  int file = open(path, O_RDONLY);
  if (file < 0) return perror("secret"), 1;
  marker[read(file, marker, sizeof marker - 1)] = 0;
  close(file);
  pid_t child = fork();
  if (child == 0) {
    char variable[96];
    snprintf(variable, sizeof variable, "WALLET_SECRET=%s", marker);
    char *environment[] = {variable, NULL};
    char *arguments[] = {"stand", "wait", NULL};
    snprintf(path, sizeof path, "%s/bin/stand", folder);
    execve(path, arguments, environment);
    _exit(1);
  }
  struct sockaddr_un name;
  snprintf(path, sizeof path, "%s/run/keeper.sock", folder);
  unlink(path);
  int server = address(path, &name);
  if (bind(server, (struct sockaddr *)&name, sizeof name) || chmod(path, 0666) || listen(server, 5)) return perror("socket"), 1;
  snprintf(path, sizeof path, "%s/run/pids", folder);
  FILE *pids = fopen(path, "w");
  fprintf(pids, "%d %d %d\n", getpid(), child, geteuid());
  fclose(pids);
  for (;;) {
    int peer = accept(server, NULL, NULL);
    uid_t user;
    gid_t group;
    if (peer < 0 || getpeereid(peer, &user, &group)) continue;
    // The agent sends an authorization and the name of the right. The keeper asks authd itself. The prompt appears in the
    // session of the agent, and the answer goes to the keeper.
    struct { AuthorizationExternalForm form; char right[127]; char may_prompt; } request;
    if (recv(peer, &request, sizeof request, MSG_WAITALL) == sizeof request) {
      request.right[126] = 0;
      AuthorizationRef ref;
      OSStatus status = AuthorizationCreateFromExternalForm(&request.form, &ref);
      if (status == 0) {
        status = rights(ref, request.right, NULL, NULL,
                        kAuthorizationFlagExtendRights | (request.may_prompt ? kAuthorizationFlagInteractionAllowed : 0));
        AuthorizationFree(ref, kAuthorizationFlagDefaults);
      }
      dprintf(peer, "peer uid %d, keeper sees %d\n", user, status);
    }
    close(peer);
  }
}

static void report(const char *what, int is_reached) { printf("%s %s\n", what, is_reached ? "REACHED" : strerror(errno)); }

// probe <folder> <keeper pid> <child pid>: what a program of this user reaches.
static int probe(const char *folder, pid_t holder, pid_t child) {
  char path[256];
  snprintf(path, sizeof path, "%s/private/secret", folder);
  errno = 0;
  report("file", open(path, O_RDONLY) >= 0);
  snprintf(path, sizeof path, "%s/bin/stand", folder);
  report("replace-program", open(path, O_WRONLY) >= 0);
  int query[] = {CTL_KERN, KERN_PROCARGS2, child};
  static char buffer[1 << 20];
  size_t size = sizeof buffer;
  errno = 0;
  int failed = sysctl(query, 3, buffer, &size, NULL, 0);
  int found = !failed && memmem(buffer, size, "MARKER-", 7) != NULL;
  if (!failed && !found) puts("child-environment not in the answer");
  else report("child-environment", found);
  errno = 0;
  report("signal", kill(holder, 0) == 0);
  return 0;
}

// ask <folder> <right> <mode> [user password]: none, password (the agent agrees by itself and passes that on), prompt (the
// keeper asks the owner), then a replay without a prompt.
static int ask(int count, char **values) {
  AuthorizationRef ref;
  AuthorizationCreate(NULL, NULL, 0, &ref);
  if (!strcmp(values[4], "password"))
    printf("agent gets %d\n", rights(ref, values[3], values[5], values[6], kAuthorizationFlagExtendRights));
  struct { AuthorizationExternalForm form; char right[127]; char may_prompt; } request = {0};
  AuthorizationMakeExternalForm(ref, &request.form);
  strlcpy(request.right, values[3], sizeof request.right);
  for (int turn = 1; turn <= 2; turn++) { // the second turn is a replay of the same yes
    request.may_prompt = turn == 1 && !strcmp(values[4], "prompt");
    char path[256], answer[128] = {0};
    struct sockaddr_un name;
    snprintf(path, sizeof path, "%s/run/keeper.sock", values[2]);
    int peer = address(path, &name);
    if (connect(peer, (struct sockaddr *)&name, sizeof name)) return perror("connect"), 1;
    write(peer, &request, sizeof request);
    read(peer, answer, sizeof answer - 1);
    printf("turn %d: %s", turn, answer);
    close(peer);
  }
  return 0;
}

int main(int count, char **values) {
  setbuf(stdout, NULL);
  if (count == 2 && !strcmp(values[1], "wait")) for (;;) pause();
  if (count == 3 && !strcmp(values[1], "keeper")) return keeper(values[2]);
  if (count == 5 && !strcmp(values[1], "probe")) return probe(values[2], atoi(values[3]), atoi(values[4]));
  if (count >= 5 && !strcmp(values[1], "ask")) return ask(count, values);
  return 2;
}
